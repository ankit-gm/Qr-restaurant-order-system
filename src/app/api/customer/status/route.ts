import { NextResponse } from 'next/server';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import { calculateGstBreakdown } from '@/lib/money';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { qrTokenSchema } from '@/lib/validation';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tokenParsed = qrTokenSchema.safeParse(searchParams.get('token') ?? '');

  if (!tokenParsed.success) {
    return NextResponse.json(
      { error: 'Invalid table QR code.' },
      { status: 400 }
    );
  }

  const limit = await checkCustomerRateLimit(request, tokenParsed.data, 'status');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured yet. Add Supabase keys to .env.local.' },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();

  const { data: table, error: tableError } = await admin
    .from('tables')
    .select('id, label, restaurant_id, is_active')
    .eq('qr_token', tokenParsed.data)
    .eq('is_active', true)
    .maybeSingle();

  if (tableError || !table) {
    return NextResponse.json(
      { error: 'This table QR code is invalid or inactive.' },
      { status: 404 }
    );
  }

  const { data: session } = await admin
    .from('table_sessions')
    .select('id, status, gst_rate_percent, confirmed_at, opened_at')
    .eq('table_id', table.id)
    .in('status', ['open', 'billing'])
    .maybeSingle();

  if (!session) {
    return NextResponse.json({
      table: { label: table.label },
      session: null,
      orders: [],
      billEstimate: null,
    });
  }

  const { data: orders, error: ordersError } = await admin
    .from('orders')
    .select(
      'id, order_number, status, customer_note, subtotal_paise, cancellation_reason, created_at, confirmed_at, cooking_at, ready_at, served_at, cancelled_at'
    )
    .eq('table_session_id', session.id)
    .order('order_number', { ascending: false });

  if (ordersError) {
    return NextResponse.json(
      { error: 'Could not load order status right now.' },
      { status: 500 }
    );
  }

  const orderIds = (orders ?? []).map((o) => o.id);
  const { data: items } =
    orderIds.length > 0
      ? await admin
          .from('order_items')
          .select('id, order_id, item_name, unit_price_paise, quantity, note, line_total_paise')
          .in('order_id', orderIds)
      : { data: [] };

  const itemsByOrder = new Map<string, typeof items>();
  for (const item of items ?? []) {
    const existing = itemsByOrder.get(item.order_id) ?? [];
    existing.push(item);
    itemsByOrder.set(item.order_id, existing);
  }

  const billableSubtotalPaise = (orders ?? [])
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.subtotal_paise, 0);

  const billEstimate = calculateGstBreakdown(
    billableSubtotalPaise,
    Number(session.gst_rate_percent)
  );

  return NextResponse.json({
    table: { label: table.label },
    session: {
      id: session.id,
      status: session.status,
      confirmed: Boolean(session.confirmed_at),
      openedAt: session.opened_at,
    },
    orders: (orders ?? []).map((order) => ({
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      customerNote: order.customer_note,
      subtotalPaise: order.subtotal_paise,
      cancellationReason: order.cancellation_reason,
      createdAt: order.created_at,
      items: (itemsByOrder.get(order.id) ?? []).map((i) => ({
        id: i.id,
        itemName: i.item_name,
        unitPricePaise: i.unit_price_paise,
        quantity: i.quantity,
        note: i.note,
        lineTotalPaise: i.line_total_paise,
      })),
    })),
    billEstimate,
  });
}
