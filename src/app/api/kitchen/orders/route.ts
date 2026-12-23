import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { KITCHEN_VISIBLE_STATUSES } from '@/lib/order-visibility';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET() {
  const auth = await requireStaffApi(['kitchen', 'admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();

  const { data: orders, error: ordersError } = await supabase
    .from('orders')
    .select(
      'id, table_id, table_session_id, order_number, status, customer_note, created_at, confirmed_at, cooking_at, ready_at'
    )
    .eq('restaurant_id', auth.staff.restaurantId)
    .in('status', [...KITCHEN_VISIBLE_STATUSES])
    .order('created_at', { ascending: true });

  if (ordersError) {
    return NextResponse.json(
      { error: 'Could not load kitchen queue.' },
      { status: 500 }
    );
  }

  const orderIds = (orders ?? []).map((o) => o.id);
  const tableIds = Array.from(new Set((orders ?? []).map((o) => o.table_id)));

  const [{ data: items }, { data: tables }] = await Promise.all([
    orderIds.length > 0
      ? supabase
          .from('order_items')
          .select('id, order_id, item_name, quantity, note')
          .in('order_id', orderIds)
      : Promise.resolve({ data: [] }),
    tableIds.length > 0
      ? supabase
          .from('tables')
          .select('id, label')
          .in('id', tableIds)
      : Promise.resolve({ data: [] }),
  ]);

  const tableLabelById = new Map((tables ?? []).map((t) => [t.id, t.label]));
  const itemsByOrder = new Map<string, typeof items>();
  for (const item of items ?? []) {
    const existing = itemsByOrder.get(item.order_id) ?? [];
    existing.push(item);
    itemsByOrder.set(item.order_id, existing);
  }

  return NextResponse.json({
    orders: (orders ?? []).map((order) => ({
      id: order.id,
      tableLabel: tableLabelById.get(order.table_id) ?? '?',
      orderNumber: order.order_number,
      status: order.status,
      customerNote: order.customer_note,
      createdAt: order.created_at,
      confirmedAt: order.confirmed_at,
      cookingAt: order.cooking_at,
      readyAt: order.ready_at,
      items: (itemsByOrder.get(order.id) ?? []).map((item) => ({
        id: item.id,
        itemName: item.item_name,
        quantity: item.quantity,
        note: item.note,
      })),
    })),
  });
}
