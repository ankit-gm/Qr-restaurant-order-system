import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import {
  createRazorpayTestClient,
  isRazorpayTestConfigured,
  verifyRazorpayCheckoutSignature,
} from '@/lib/razorpay';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { qrTokenSchema } from '@/lib/validation';

const verifySchema = z.object({
  qrToken: qrTokenSchema,
  razorpayOrderId: z.string().trim().min(5).max(100),
  razorpayPaymentId: z.string().trim().min(5).max(100),
  razorpaySignature: z.string().trim().min(10).max(200),
});

/**
 * Server-side Checkout confirmation endpoint.
 * NEVER trusts browser success alone:
 *   1. Confirms the order belongs to this QR token's table.
 *   2. Verifies HMAC-SHA256 signature with RAZORPAY_KEY_SECRET.
 *   3. Fetches the authoritative payment state from Razorpay's API.
 *   4. Only settles if Razorpay reports status === 'captured', INR, and exact amount.
 */
export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = verifySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid payment verification details.' },
      { status: 400 }
    );
  }

  const limit = await checkCustomerRateLimit(request, parsed.data.qrToken, 'payment');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured() || !isRazorpayTestConfigured()) {
    return NextResponse.json(
      { error: 'Payment verification is not configured.' },
      { status: 503 }
    );
  }

  const signatureOk = verifyRazorpayCheckoutSignature(
    parsed.data.razorpayOrderId,
    parsed.data.razorpayPaymentId,
    parsed.data.razorpaySignature,
    process.env.RAZORPAY_KEY_SECRET ?? ''
  );
  if (!signatureOk) {
    return NextResponse.json(
      { error: 'Invalid payment signature.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  const { data: table } = await admin
    .from('tables')
    .select('id')
    .eq('qr_token', parsed.data.qrToken)
    .eq('is_active', true)
    .maybeSingle();

  if (!table) {
    return NextResponse.json({ error: 'Invalid table QR code.' }, { status: 404 });
  }

  const { data: payment } = await admin
    .from('payments')
    .select('id, table_session_id, total_paise, razorpay_order_id')
    .eq('razorpay_order_id', parsed.data.razorpayOrderId)
    .eq('method', 'online')
    .maybeSingle();

  if (!payment) {
    return NextResponse.json({ error: 'Payment order not found.' }, { status: 404 });
  }

  const { data: session } = await admin
    .from('table_sessions')
    .select('table_id')
    .eq('id', payment.table_session_id)
    .maybeSingle();

  if (!session || session.table_id !== table.id) {
    return NextResponse.json(
      { error: 'Payment does not belong to this table.' },
      { status: 403 }
    );
  }

  // Authoritative server-to-server check with Razorpay API.
  const { client } = createRazorpayTestClient();
  const rzpPayment = await client.payments.fetch(parsed.data.razorpayPaymentId);

  if (rzpPayment.order_id !== parsed.data.razorpayOrderId) {
    return NextResponse.json(
      { error: 'Payment order ID mismatch.' },
      { status: 400 }
    );
  }

  if (rzpPayment.currency !== 'INR' || Number(rzpPayment.amount) !== payment.total_paise) {
    return NextResponse.json(
      { error: 'Payment amount or currency mismatch.' },
      { status: 400 }
    );
  }

  if (rzpPayment.status !== 'captured') {
    return NextResponse.json(
      {
        ok: true,
        outcome: 'pending_verification',
        message: 'Waiting for payment capture confirmation from Razorpay.',
      },
      { status: 202 }
    );
  }

  const paidAtIso =
    typeof rzpPayment.created_at === 'number'
      ? new Date(rzpPayment.created_at * 1000).toISOString()
      : null;

  const { data, error } = await admin.rpc('complete_razorpay_payment', {
    p_razorpay_order_id: parsed.data.razorpayOrderId,
    p_razorpay_payment_id: parsed.data.razorpayPaymentId,
    p_amount_paise: Number(rzpPayment.amount),
    p_currency: rzpPayment.currency,
    p_paid_at: paidAtIso,
  });

  if (error) {
    const mapped = mapRpcError(error.message);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code },
      { status: mapped.status }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
