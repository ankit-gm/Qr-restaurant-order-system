import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { isServiceRoleEnvConfigured } from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  note: z.string().trim().max(480).optional(),
});

/**
 * Manual admin acknowledgement ONLY after the admin has issued a refund
 * inside the Razorpay Dashboard. Never triggers an automatic Razorpay refund.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ paymentId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { paymentId } = await context.params;
  if (!uuidSchema.safeParse(paymentId).success) {
    return NextResponse.json({ error: 'Invalid payment ID.' }, { status: 400 });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const parsed = bodySchema.safeParse(body);
  const note = parsed.success ? parsed.data.note : undefined;

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Server service role key is not configured.' },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: existing, error: fetchError } = await admin
    .from('payments')
    .select('id, status, refund_reason, restaurant_id')
    .eq('id', paymentId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json({ error: 'Payment not found.' }, { status: 404 });
  }

  if (existing.status !== 'refund_required') {
    return NextResponse.json(
      { error: `Only refund_required payments can be marked refunded (current: ${existing.status}).` },
      { status: 409 }
    );
  }

  const updatedReason = note
    ? `${existing.refund_reason ?? 'Late payment'} — Refunded manually: ${note}`.slice(0, 500)
    : existing.refund_reason;

  const { error: updateError } = await admin
    .from('payments')
    .update({
      status: 'refunded',
      needs_refund: false,
      refund_reason: updatedReason,
    })
    .eq('id', existing.id)
    .eq('restaurant_id', auth.staff.restaurantId)
    .eq('status', 'refund_required');

  if (updateError) {
    return NextResponse.json(
      { error: 'Could not update refund status.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, status: 'refunded' });
}
