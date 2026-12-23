import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET() {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();
  const { data: payments, error } = await supabase
    .from('payments')
    .select(
      'id, table_session_id, method, status, total_paise, razorpay_order_id, razorpay_payment_id, needs_refund, refund_reason, paid_at, flagged_at, created_at'
    )
    .eq('restaurant_id', auth.staff.restaurantId)
    .in('status', ['refund_required', 'refunded'])
    .order('flagged_at', { ascending: false, nullsFirst: false })
    .limit(100);

  if (error) {
    return NextResponse.json(
      { error: 'Could not load refund alerts.' },
      { status: 500 }
    );
  }

  const sessionIds = Array.from(
    new Set((payments ?? []).map((p) => p.table_session_id))
  );
  const { data: sessions } =
    sessionIds.length > 0
      ? await supabase
          .from('table_sessions')
          .select('id, table_id')
          .in('id', sessionIds)
      : { data: [] };

  const tableIds = Array.from(new Set((sessions ?? []).map((s) => s.table_id)));
  const { data: tables } =
    tableIds.length > 0
      ? await supabase
          .from('tables')
          .select('id, label')
          .in('id', tableIds)
      : { data: [] };

  const tableById = new Map((tables ?? []).map((t) => [t.id, t.label]));
  const tableIdBySession = new Map((sessions ?? []).map((s) => [s.id, s.table_id]));

  return NextResponse.json({
    refunds: (payments ?? []).map((p) => {
      const tableId = tableIdBySession.get(p.table_session_id);
      return {
        id: p.id,
        tableLabel: tableId ? (tableById.get(tableId) ?? '?') : '?',
        status: p.status,
        needsRefund: p.needs_refund,
        totalPaise: p.total_paise,
        razorpayOrderId: p.razorpay_order_id,
        razorpayPaymentId: p.razorpay_payment_id,
        refundReason: p.refund_reason,
        paidAt: p.paid_at,
        flaggedAt: p.flagged_at,
      };
    }),
  });
}
