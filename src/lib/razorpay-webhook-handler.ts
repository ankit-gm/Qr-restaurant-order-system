import { verifyRazorpayWebhookSignature } from '@/lib/razorpay';
import type { Json } from '@/lib/supabase/database.types';

export interface WebhookDeps {
  recordEvent(input: {
    eventId: string;
    eventType: string;
    payload: Json;
  }): Promise<'inserted' | 'duplicate'>;
  updateEventStatus(
    eventId: string,
    status: 'processed' | 'ignored' | 'failed',
    errorMessage?: string | null
  ): Promise<void>;
  completeRazorpayPayment(input: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    amountPaise: number;
    currency: string;
    paidAtIso: string | null;
  }): Promise<{ outcome: string; refund_reason?: string; invoice_number?: string }>;
  markPendingPaymentFailed(
    razorpayOrderId: string,
    reason: string
  ): Promise<{ updated: boolean }>;
}

export interface WebhookHandleResult {
  status: number;
  body: Record<string, unknown>;
}

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        created_at?: number;
        error_description?: string;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        amount_paid?: number;
        currency?: string;
      };
    };
  };
}

/**
 * Pure, dependency-injected Razorpay webhook handler.
 * Guarantees:
 * - Strict HMAC-SHA256 verification on raw body before trusting payload
 * - Deduplication via unique webhook_events.event_id
 * - Out-of-order safety: payment.failed never overwrites paid/refund_required/refunded
 * - Server-side amount, currency, and order_id verification via complete_razorpay_payment
 * - Late captures flagged refund_required (never closes session or double-invoices)
 */
export async function handleRazorpayWebhook(
  input: {
    rawBody: string;
    signatureHeader: string | null;
    eventIdHeader: string | null;
    webhookSecret: string;
  },
  deps: WebhookDeps
): Promise<WebhookHandleResult> {
  if (!input.signatureHeader) {
    return { status: 401, body: { error: 'Missing webhook signature' } };
  }

  const valid = verifyRazorpayWebhookSignature(
    input.rawBody,
    input.signatureHeader,
    input.webhookSecret
  );
  if (!valid) {
    return { status: 401, body: { error: 'Invalid webhook signature' } };
  }

  const eventId = input.eventIdHeader?.trim();
  if (!eventId) {
    return { status: 400, body: { error: 'Missing x-razorpay-event-id header' } };
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(input.rawBody) as RazorpayWebhookPayload;
  } catch {
    return { status: 400, body: { error: 'Invalid JSON payload' } };
  }

  const eventType = parsed.event?.trim() || 'unknown';

  const recordOutcome = await deps.recordEvent({
    eventId,
    eventType,
    payload: parsed as unknown as Json,
  });

  if (recordOutcome === 'duplicate') {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  try {
    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const paymentEntity = parsed.payload?.payment?.entity;
      const orderEntity = parsed.payload?.order?.entity;

      const razorpayOrderId = paymentEntity?.order_id ?? orderEntity?.id;
      const razorpayPaymentId = paymentEntity?.id;
      const amountPaise =
        paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount;
      const currency = paymentEntity?.currency ?? orderEntity?.currency;
      const paidAtIso =
        typeof paymentEntity?.created_at === 'number'
          ? new Date(paymentEntity.created_at * 1000).toISOString()
          : null;

      if (
        !razorpayOrderId ||
        !razorpayPaymentId ||
        typeof amountPaise !== 'number' ||
        !currency
      ) {
        await deps.updateEventStatus(
          eventId,
          'failed',
          'Missing required payment fields in webhook payload'
        );
        return {
          status: 400,
          body: { error: 'Missing required payment fields in webhook payload' },
        };
      }

      const rpcRes = await deps.completeRazorpayPayment({
        razorpayOrderId,
        razorpayPaymentId,
        amountPaise,
        currency,
        paidAtIso,
      });

      await deps.updateEventStatus(eventId, 'processed', null);
      return {
        status: 200,
        body: { ok: true, eventType, outcome: rpcRes.outcome },
      };
    }

    if (eventType === 'payment.failed') {
      const paymentEntity = parsed.payload?.payment?.entity;
      const razorpayOrderId = paymentEntity?.order_id;
      if (!razorpayOrderId) {
        await deps.updateEventStatus(eventId, 'ignored', 'No order_id on payment.failed');
        return { status: 200, body: { ok: true, ignored: true } };
      }

      const reason =
        paymentEntity?.error_description?.trim().slice(0, 480) ||
        'Razorpay payment failed';

      // Only updates rows still in 'pending' (never downgrades paid/refund_required/refunded).
      const failRes = await deps.markPendingPaymentFailed(razorpayOrderId, reason);
      await deps.updateEventStatus(eventId, 'processed', null);
      return {
        status: 200,
        body: { ok: true, eventType, updated: failRes.updated },
      };
    }

    await deps.updateEventStatus(eventId, 'ignored', null);
    return { status: 200, body: { ok: true, ignored: true, eventType } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing failed';
    await deps.updateEventStatus(eventId, 'failed', msg);

    // Return 400/200 for permanent data mismatches vs 500 for transient failures.
    if (
      msg.includes('AMOUNT_MISMATCH') ||
      msg.includes('CURRENCY_MISMATCH') ||
      msg.includes('PAYMENT_ORDER_NOT_FOUND')
    ) {
      return { status: 400, body: { error: msg } };
    }
    return { status: 500, body: { error: 'Webhook processing error' } };
  }
}
