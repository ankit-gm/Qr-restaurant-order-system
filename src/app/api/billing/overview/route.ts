import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { calculateGstBreakdown } from '@/lib/money';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET() {
  const auth = await requireStaffApi(['billing', 'admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();

  const [
    { data: sessions, error: sessionsError },
    { data: tables },
    { data: payments, error: paymentsError },
  ] = await Promise.all([
    supabase
      .from('table_sessions')
      .select(
        'id, table_id, status, gst_rate_percent, confirmed_at, billing_started_at, opened_at'
      )
      .eq('restaurant_id', auth.staff.restaurantId)
      .in('status', ['open', 'billing'])
      .order('opened_at', { ascending: true }),
    supabase
      .from('tables')
      .select('id, label')
      .eq('restaurant_id', auth.staff.restaurantId),
    supabase
      .from('payments')
      .select(
        'id, table_session_id, method, status, invoice_number, financial_year, subtotal_paise, cgst_paise, sgst_paise, gst_paise, total_paise, needs_refund, refund_reason, failure_reason, paid_at, flagged_at, created_at'
      )
      .eq('restaurant_id', auth.staff.restaurantId)
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  if (sessionsError || paymentsError) {
    return NextResponse.json(
      { error: 'Could not load billing data.' },
      { status: 500 }
    );
  }

  const sessionIds = (sessions ?? []).map((s) => s.id);
  const paymentSessionIds = Array.from(
    new Set((payments ?? []).map((p) => p.table_session_id))
  );

  const [{ data: orders }, { data: paymentSessions }] = await Promise.all([
    sessionIds.length > 0
      ? supabase
          .from('orders')
          .select('id, table_session_id, order_number, status, subtotal_paise')
          .in('table_session_id', sessionIds)
      : Promise.resolve({ data: [] }),
    paymentSessionIds.length > 0
      ? supabase
          .from('table_sessions')
          .select('id, table_id')
          .in('id', paymentSessionIds)
      : Promise.resolve({ data: [] }),
  ]);

  const tableLabelById = new Map((tables ?? []).map((t) => [t.id, t.label]));
  const tableIdBySessionId = new Map([
    ...(sessions ?? []).map((s) => [s.id, s.table_id] as const),
    ...(paymentSessions ?? []).map((s) => [s.id, s.table_id] as const),
  ]);

  const activeSessions = (sessions ?? []).map((session) => {
    const sOrders = (orders ?? []).filter((o) => o.table_session_id === session.id);
    const unservedCount = sOrders.filter(
      (o) => o.status !== 'served' && o.status !== 'cancelled'
    ).length;
    const servedOrders = sOrders.filter((o) => o.status === 'served');
    const cancelledCount = sOrders.filter((o) => o.status === 'cancelled').length;
    const servedSubtotalPaise = servedOrders.reduce(
      (sum, o) => sum + o.subtotal_paise,
      0
    );
    const breakdown = calculateGstBreakdown(
      servedSubtotalPaise,
      Number(session.gst_rate_percent)
    );
    const pendingPayments = (payments ?? []).filter(
      (p) => p.table_session_id === session.id && p.status === 'pending'
    ).length;

    return {
      id: session.id,
      tableLabel: tableLabelById.get(session.table_id) ?? '?',
      status: session.status,
      confirmed: Boolean(session.confirmed_at),
      openedAt: session.opened_at,
      billingStartedAt: session.billing_started_at,
      servedCount: servedOrders.length,
      unservedCount,
      cancelledCount,
      pendingPayments,
      canStartBilling:
        session.status === 'open' && unservedCount === 0 && servedOrders.length > 0,
      breakdown,
    };
  });

  const recentPayments = (payments ?? []).map((p) => {
    const tableId = tableIdBySessionId.get(p.table_session_id);
    return {
      id: p.id,
      tableLabel: tableId ? (tableLabelById.get(tableId) ?? '?') : '?',
      method: p.method,
      status: p.status,
      invoiceNumber: p.invoice_number,
      financialYear: p.financial_year,
      totalPaise: p.total_paise,
      needsRefund: p.needs_refund,
      refundReason: p.refund_reason,
      failureReason: p.failure_reason,
      paidAt: p.paid_at,
      createdAt: p.created_at,
    };
  });

  return NextResponse.json({
    activeSessions,
    recentPayments,
  });
}
