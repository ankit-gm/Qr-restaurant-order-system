import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { qrTokenSchema } from '@/lib/validation';

const bodySchema = z.object({
  qrToken: qrTokenSchema,
  razorpayOrderId: z.string().trim().min(5).max(100),
  reason: z.string().trim().max(480).optional(),
});

/**
 * Marks a customer's own pending Razorpay attempt as failed when they cancel
 * or dismiss Checkout, so any late capture is flagged refund_required.
 */
export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request details.' }, { status: 400 });
  }

  const limit = await checkCustomerRateLimit(request, parsed.data.qrToken, 'payment');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured.' },
      { status: 503 }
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
    .select('id, table_session_id, status')
    .eq('razorpay_order_id', parsed.data.razorpayOrderId)
    .eq('method', 'online')
    .maybeSingle();

  if (!payment) {
    return NextResponse.json({ ok: true, updated: false });
  }

  const { data: session } = await admin
    .from('table_sessions')
    .select('table_id')
    .eq('id', payment.table_session_id)
    .maybeSingle();

  if (!session || session.table_id !== table.id) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  // Only marks still-pending attempts failed (never touches paid/refund_required/refunded).
  const { data: updated } = await admin
    .from('payments')
    .update({
      status: 'failed',
      failure_reason: parsed.data.reason || 'Checkout dismissed by guest',
    })
    .eq('id', payment.id)
    .eq('status', 'pending')
    .select('id');

  return NextResponse.json({ ok: true, updated: (updated?.length ?? 0) > 0 });
}
