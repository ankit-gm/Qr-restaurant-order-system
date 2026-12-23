import { NextResponse } from 'next/server';
import { isServiceRoleEnvConfigured } from '@/lib/customer-rate-limit';
import { isRazorpayWebhookConfigured } from '@/lib/razorpay';
import { handleRazorpayWebhook } from '@/lib/razorpay-webhook-handler';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  if (!isServiceRoleEnvConfigured() || !isRazorpayWebhookConfigured()) {
    return NextResponse.json(
      { error: 'Webhook environment is not configured.' },
      { status: 503 }
    );
  }

  // Must read exact raw body text before JSON.parse so HMAC matches byte-for-byte.
  const rawBody = await request.text();
  const signatureHeader = request.headers.get('x-razorpay-signature');
  const eventIdHeader = request.headers.get('x-razorpay-event-id');
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET ?? '';

  const admin = createSupabaseAdminClient();

  const result = await handleRazorpayWebhook(
    {
      rawBody,
      signatureHeader,
      eventIdHeader,
      webhookSecret,
    },
    {
      async recordEvent({ eventId, eventType, payload }) {
        const { error } = await admin.from('webhook_events').insert({
          provider: 'razorpay',
          event_id: eventId,
          event_type: eventType,
          signature_verified: true,
          payload,
          status: 'received',
        });

        if (error) {
          if (error.code === '23505') return 'duplicate';
          throw new Error(error.message);
        }
        return 'inserted';
      },
      async updateEventStatus(eventId, status, errorMessage = null) {
        await admin
          .from('webhook_events')
          .update({
            status,
            error_message: errorMessage,
            processed_at: new Date().toISOString(),
          })
          .eq('event_id', eventId);
      },
      async completeRazorpayPayment(input) {
        const { data, error } = await admin.rpc('complete_razorpay_payment', {
          p_razorpay_order_id: input.razorpayOrderId,
          p_razorpay_payment_id: input.razorpayPaymentId,
          p_amount_paise: input.amountPaise,
          p_currency: input.currency,
          p_paid_at: input.paidAtIso,
        });
        if (error) throw new Error(error.message);
        return data as {
          outcome: string;
          refund_reason?: string;
          invoice_number?: string;
        };
      },
      async markPendingPaymentFailed(razorpayOrderId, reason) {
        const { data, error } = await admin
          .from('payments')
          .update({ status: 'failed', failure_reason: reason })
          .eq('razorpay_order_id', razorpayOrderId)
          .eq('method', 'online')
          .eq('status', 'pending')
          .select('id');
        if (error) throw new Error(error.message);
        return { updated: (data?.length ?? 0) > 0 };
      },
    }
  );

  return NextResponse.json(result.body, { status: result.status });
}
