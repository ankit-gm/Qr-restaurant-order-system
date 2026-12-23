import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  getIstDateRangeBoundsUtc,
  getIstDateString,
  shiftIstDate,
} from '@/lib/india-time';
import { UpstashRedisRateLimiter } from '@/lib/rate-limit';
import {
  assertRazorpayTestKey,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from '@/lib/razorpay';
import {
  handleRazorpayWebhook,
  type WebhookDeps,
} from '@/lib/razorpay-webhook-handler';

const SECRET = 'whsec_test_secret_12345';

function signBody(rawBody: string, secret = SECRET): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

function makeDeps() {
  const seenEvents = new Set<string>();
  const eventStatuses = new Map<string, { status: string; error?: string | null }>();
  const payments = new Map<
    string,
    { status: 'pending' | 'paid' | 'failed' | 'refund_required' | 'refunded'; totalPaise: number }
  >([
    ['order_ok', { status: 'pending', totalPaise: 52500 }],
    ['order_late', { status: 'failed', totalPaise: 52500 }],
  ]);

  const deps: WebhookDeps = {
    recordEvent: vi.fn(async ({ eventId }) => {
      if (seenEvents.has(eventId)) return 'duplicate';
      seenEvents.add(eventId);
      return 'inserted';
    }),
    updateEventStatus: vi.fn(async (eventId, status, errorMessage = null) => {
      eventStatuses.set(eventId, { status, error: errorMessage });
    }),
    completeRazorpayPayment: vi.fn(
      async ({ razorpayOrderId, amountPaise, currency }) => {
        const pay = payments.get(razorpayOrderId);
        if (!pay) throw new Error('PAYMENT_ORDER_NOT_FOUND');
        if (currency !== 'INR') throw new Error('CURRENCY_MISMATCH');
        if (amountPaise !== pay.totalPaise) throw new Error('AMOUNT_MISMATCH');
        if (pay.status === 'paid') {
          return { outcome: 'already_paid', invoice_number: 'SRK/26-27/00001' };
        }
        if (pay.status === 'refund_required') {
          return { outcome: 'already_flagged_refund' };
        }
        if (pay.status === 'failed') {
          pay.status = 'refund_required';
          return {
            outcome: 'refund_required',
            refund_reason: 'Late online capture on a cancelled/failed payment attempt',
          };
        }
        pay.status = 'paid';
        return { outcome: 'paid', invoice_number: 'SRK/26-27/00001' };
      }
    ),
    markPendingPaymentFailed: vi.fn(async (razorpayOrderId) => {
      const pay = payments.get(razorpayOrderId);
      if (pay && pay.status === 'pending') {
        pay.status = 'failed';
        return { updated: true };
      }
      return { updated: false };
    }),
  };

  return { deps, eventStatuses, payments };
}

describe('Razorpay test-mode guards & signatures', () => {
  it('allows only rzp_test_ keys and rejects live keys', () => {
    expect(() => assertRazorpayTestKey('rzp_test_abc123')).not.toThrow();
    expect(() => assertRazorpayTestKey('rzp_live_abc123')).toThrow();
    expect(() => assertRazorpayTestKey('')).toThrow();
  });

  it('verifies webhook and checkout HMAC-SHA256 signatures safely', () => {
    const body = '{"event":"payment.captured"}';
    expect(verifyRazorpayWebhookSignature(body, signBody(body), SECRET)).toBe(true);
    expect(verifyRazorpayWebhookSignature(body, 'bad-sig', SECRET)).toBe(false);
    expect(verifyRazorpayWebhookSignature(body, null, SECRET)).toBe(false);

    const checkoutSig = signBody('order_1|pay_1', 'key_secret_test');
    expect(
      verifyRazorpayCheckoutSignature('order_1', 'pay_1', checkoutSig, 'key_secret_test')
    ).toBe(true);
    expect(
      verifyRazorpayCheckoutSignature('order_1', 'pay_2', checkoutSig, 'key_secret_test')
    ).toBe(false);
  });
});

describe('Razorpay webhook handler (duplicate, out-of-order, wrong-amount, late)', () => {
  it('rejects invalid signatures without recording the event', async () => {
    const { deps } = makeDeps();
    const rawBody = JSON.stringify({ event: 'payment.captured' });
    const res = await handleRazorpayWebhook(
      {
        rawBody,
        signatureHeader: 'wrong',
        eventIdHeader: 'evt_bad',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(res.status).toBe(401);
    expect(deps.recordEvent).not.toHaveBeenCalled();
  });

  it('handles duplicate event_id deliveries idempotently', async () => {
    const { deps, payments } = makeDeps();
    const rawBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_1',
            order_id: 'order_ok',
            amount: 52500,
            currency: 'INR',
            created_at: 1766491200,
          },
        },
      },
    });
    const sig = signBody(rawBody);

    const first = await handleRazorpayWebhook(
      { rawBody, signatureHeader: sig, eventIdHeader: 'evt_dup_1', webhookSecret: SECRET },
      deps
    );
    const second = await handleRazorpayWebhook(
      { rawBody, signatureHeader: sig, eventIdHeader: 'evt_dup_1', webhookSecret: SECRET },
      deps
    );

    expect(first.status).toBe(200);
    expect(first.body.outcome).toBe('paid');
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(deps.completeRazorpayPayment).toHaveBeenCalledTimes(1);
    expect(payments.get('order_ok')?.status).toBe('paid');
  });

  it('handles out-of-order payment.failed after payment.captured and order.paid after capture', async () => {
    const { deps, payments } = makeDeps();

    const capturedBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_1', order_id: 'order_ok', amount: 52500, currency: 'INR' },
        },
      },
    });
    await handleRazorpayWebhook(
      {
        rawBody: capturedBody,
        signatureHeader: signBody(capturedBody),
        eventIdHeader: 'evt_cap',
        webhookSecret: SECRET,
      },
      deps
    );

    // Out-of-order failure event arrives later -> must NOT downgrade paid!
    const failedBody = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_1',
            order_id: 'order_ok',
            error_description: 'Delayed failure webhook',
          },
        },
      },
    });
    const failedRes = await handleRazorpayWebhook(
      {
        rawBody: failedBody,
        signatureHeader: signBody(failedBody),
        eventIdHeader: 'evt_late_fail',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(failedRes.status).toBe(200);
    expect(failedRes.body.updated).toBe(false);
    expect(payments.get('order_ok')?.status).toBe('paid');

    // Out-of-order order.paid arrives with a new event_id -> idempotent already_paid
    const orderPaidBody = JSON.stringify({
      event: 'order.paid',
      payload: {
        payment: {
          entity: { id: 'pay_1', order_id: 'order_ok', amount: 52500, currency: 'INR' },
        },
      },
    });
    const orderPaidRes = await handleRazorpayWebhook(
      {
        rawBody: orderPaidBody,
        signatureHeader: signBody(orderPaidBody),
        eventIdHeader: 'evt_order_paid',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(orderPaidRes.status).toBe(200);
    expect(orderPaidRes.body.outcome).toBe('already_paid');
  });

  it('rejects wrong-amount and wrong-currency webhooks and logs them failed', async () => {
    const { deps, eventStatuses, payments } = makeDeps();

    const wrongAmtBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_bad', order_id: 'order_ok', amount: 100, currency: 'INR' },
        },
      },
    });
    const amtRes = await handleRazorpayWebhook(
      {
        rawBody: wrongAmtBody,
        signatureHeader: signBody(wrongAmtBody),
        eventIdHeader: 'evt_bad_amt',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(amtRes.status).toBe(400);
    expect(eventStatuses.get('evt_bad_amt')?.status).toBe('failed');
    expect(payments.get('order_ok')?.status).toBe('pending');

    const wrongCurBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_usd', order_id: 'order_ok', amount: 52500, currency: 'USD' },
        },
      },
    });
    const curRes = await handleRazorpayWebhook(
      {
        rawBody: wrongCurBody,
        signatureHeader: signBody(wrongCurBody),
        eventIdHeader: 'evt_bad_cur',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(curRes.status).toBe(400);
    expect(eventStatuses.get('evt_bad_cur')?.status).toBe('failed');
    expect(payments.get('order_ok')?.status).toBe('pending');
  });

  it('flags late captures on previously failed/cancelled attempts as refund_required', async () => {
    const { deps, payments } = makeDeps();
    const lateBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_late', order_id: 'order_late', amount: 52500, currency: 'INR' },
        },
      },
    });
    const res = await handleRazorpayWebhook(
      {
        rawBody: lateBody,
        signatureHeader: signBody(lateBody),
        eventIdHeader: 'evt_late_cap',
        webhookSecret: SECRET,
      },
      deps
    );
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe('refund_required');
    expect(payments.get('order_late')?.status).toBe('refund_required');
  });

  it('mark-refunded route never calls Razorpay automatic refund API', () => {
    const markRefundedRoute = fs.readFileSync(
      path.resolve(
        __dirname,
        '../src/app/api/admin/refunds/[paymentId]/mark-refunded/route.ts'
      ),
      'utf8'
    );
    expect(markRefundedRoute).not.toContain('.refund(');
    expect(markRefundedRoute).not.toContain('createRazorpayTestClient');
  });
});

describe('India Standard Time (IST) reporting bounds', () => {
  it('rolls over calendar date at midnight IST (18:30 UTC)', () => {
    expect(getIstDateString(new Date('2026-12-23T18:29:59Z'))).toBe('2026-12-23');
    expect(getIstDateString(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24');
    expect(shiftIstDate('2026-12-23', -6)).toBe('2026-12-17');
  });

  it('converts inclusive IST date range to exact half-open UTC bounds', () => {
    const bounds = getIstDateRangeBoundsUtc('2026-12-23', '2026-12-23');
    expect(bounds).toEqual({
      startIso: '2026-12-22T18:30:00.000Z',
      endExclusiveIso: '2026-12-23T18:30:00.000Z',
      days: 1,
    });
    expect(() => getIstDateRangeBoundsUtc('2026-12-25', '2026-12-23')).toThrow();
    expect(() => getIstDateRangeBoundsUtc('2025-01-01', '2026-12-31')).toThrow();
  });
});

describe('UpstashRedisRateLimiter (shared production limiter)', () => {
  it('executes atomic INCR+PEXPIRE pipeline and enforces limit', async () => {
    let counter = 0;
    const mockFetch = vi.fn(async () => {
      counter += 1;
      return new Response(
        JSON.stringify([{ result: counter }, { result: 1 }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const limiter = new UpstashRedisRateLimiter(
      'https://example-upstash.upstash.io',
      'test_token',
      2,
      60_000,
      mockFetch,
      () => 1_700_000_000_000
    );

    const r1 = await limiter.check('customer:order:1.2.3.4:tok');
    const r2 = await limiter.check('customer:order:1.2.3.4:tok');
    const r3 = await limiter.check('customer:order:1.2.3.4:tok');

    expect(r1).toMatchObject({ allowed: true, limit: 2, remaining: 1 });
    expect(r2).toMatchObject({ allowed: true, limit: 2, remaining: 0 });
    expect(r3).toMatchObject({ allowed: false, limit: 2, remaining: 0 });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
});
