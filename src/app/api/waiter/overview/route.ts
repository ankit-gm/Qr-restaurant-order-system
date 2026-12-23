import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET() {
  const auth = await requireStaffApi(['waiter', 'admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();

  const [{ data: sessions, error: sessionsError }, { data: orders, error: ordersError }, { data: tables }] =
    await Promise.all([
      supabase
        .from('table_sessions')
        .select('id, table_id, status, confirmed_at, opened_at')
        .eq('restaurant_id', auth.staff.restaurantId)
        .eq('status', 'open')
        .order('opened_at', { ascending: true }),
      supabase
        .from('orders')
        .select(
          'id, table_id, table_session_id, order_number, status, customer_note, subtotal_paise, created_at, ready_at'
        )
        .eq('restaurant_id', auth.staff.restaurantId)
        .in('status', ['pending_confirmation', 'new', 'cooking', 'ready'])
        .order('created_at', { ascending: true }),
      supabase
        .from('tables')
        .select('id, label')
        .eq('restaurant_id', auth.staff.restaurantId),
    ]);

  if (sessionsError || ordersError) {
    return NextResponse.json(
      { error: 'Could not load waiter dashboard.' },
      { status: 500 }
    );
  }

  const orderIds = (orders ?? []).map((o) => o.id);
  const { data: items } =
    orderIds.length > 0
      ? await supabase
          .from('order_items')
          .select('id, order_id, item_name, quantity, note')
          .in('order_id', orderIds)
      : { data: [] };

  const tableLabelById = new Map((tables ?? []).map((t) => [t.id, t.label]));
  const itemsByOrder = new Map<string, typeof items>();
  for (const item of items ?? []) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const mapOrder = (o: NonNullable<typeof orders>[number]) => ({
    id: o.id,
    tableSessionId: o.table_session_id,
    tableLabel: tableLabelById.get(o.table_id) ?? '?',
    orderNumber: o.order_number,
    status: o.status,
    customerNote: o.customer_note,
    subtotalPaise: o.subtotal_paise,
    createdAt: o.created_at,
    readyAt: o.ready_at,
    items: (itemsByOrder.get(o.id) ?? []).map((i) => ({
      id: i.id,
      itemName: i.item_name,
      quantity: i.quantity,
      note: i.note,
    })),
  });

  const pendingSessions = (sessions ?? [])
    .filter((s) => !s.confirmed_at)
    .map((s) => ({
      id: s.id,
      tableLabel: tableLabelById.get(s.table_id) ?? '?',
      openedAt: s.opened_at,
      orders: (orders ?? [])
        .filter((o) => o.table_session_id === s.id && o.status === 'pending_confirmation')
        .map(mapOrder),
    }))
    .filter((s) => s.orders.length > 0);

  const readyOrders = (orders ?? []).filter((o) => o.status === 'ready').map(mapOrder);
  const inKitchenOrders = (orders ?? [])
    .filter((o) => o.status === 'new' || o.status === 'cooking')
    .map(mapOrder);

  return NextResponse.json({
    pendingSessions,
    readyOrders,
    inKitchenOrders,
  });
}
