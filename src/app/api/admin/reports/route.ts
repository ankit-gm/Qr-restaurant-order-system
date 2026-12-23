import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { getIstDateRangeBoundsUtc, getIstDateString } from '@/lib/india-time';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const todayIst = getIstDateString();
  const fromDate = searchParams.get('from')?.trim() || todayIst;
  const toDate = searchParams.get('to')?.trim() || todayIst;

  let bounds: ReturnType<typeof getIstDateRangeBoundsUtc>;
  try {
    bounds = getIstDateRangeBoundsUtc(fromDate, toDate);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid date range.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();

  const [
    { data: paidPayments, error: paidError },
    { data: refundAlerts },
    { count: cancelledOrdersCount },
  ] = await Promise.all([
    supabase
      .from('payments')
      .select(
        'id, table_session_id, method, invoice_number, subtotal_paise, cgst_paise, sgst_paise, gst_paise, total_paise, paid_at'
      )
      .eq('restaurant_id', auth.staff.restaurantId)
      .eq('status', 'paid')
      .gte('paid_at', bounds.startIso)
      .lt('paid_at', bounds.endExclusiveIso)
      .order('paid_at', { ascending: false }),
    supabase
      .from('payments')
      .select('id, total_paise, flagged_at')
      .eq('restaurant_id', auth.staff.restaurantId)
      .eq('status', 'refund_required'),
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', auth.staff.restaurantId)
      .eq('status', 'cancelled')
      .gte('cancelled_at', bounds.startIso)
      .lt('cancelled_at', bounds.endExclusiveIso),
  ]);

  if (paidError) {
    return NextResponse.json(
      { error: 'Could not load sales report.' },
      { status: 500 }
    );
  }

  const payments = paidPayments ?? [];
  let subtotalPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let gstPaise = 0;
  let totalPaise = 0;
  let cashCount = 0;
  let cashTotalPaise = 0;
  let onlineCount = 0;
  let onlineTotalPaise = 0;

  const dailyMap = new Map<
    string,
    {
      date: string;
      invoices: number;
      subtotalPaise: number;
      cgstPaise: number;
      sgstPaise: number;
      totalPaise: number;
      cashPaise: number;
      onlinePaise: number;
    }
  >();

  for (const p of payments) {
    subtotalPaise += p.subtotal_paise;
    cgstPaise += p.cgst_paise;
    sgstPaise += p.sgst_paise;
    gstPaise += p.gst_paise;
    totalPaise += p.total_paise;

    if (p.method === 'cash') {
      cashCount += 1;
      cashTotalPaise += p.total_paise;
    } else {
      onlineCount += 1;
      onlineTotalPaise += p.total_paise;
    }

    const istDay = p.paid_at ? getIstDateString(new Date(p.paid_at)) : fromDate;
    const dayEntry = dailyMap.get(istDay) ?? {
      date: istDay,
      invoices: 0,
      subtotalPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      totalPaise: 0,
      cashPaise: 0,
      onlinePaise: 0,
    };
    dayEntry.invoices += 1;
    dayEntry.subtotalPaise += p.subtotal_paise;
    dayEntry.cgstPaise += p.cgst_paise;
    dayEntry.sgstPaise += p.sgst_paise;
    dayEntry.totalPaise += p.total_paise;
    if (p.method === 'cash') dayEntry.cashPaise += p.total_paise;
    else dayEntry.onlinePaise += p.total_paise;
    dailyMap.set(istDay, dayEntry);
  }

  // Top-selling items across served orders in paid sessions
  const paidSessionIds = Array.from(new Set(payments.map((p) => p.table_session_id)));
  const topItemsMap = new Map<
    string,
    { name: string; quantity: number; revenuePaise: number }
  >();

  if (paidSessionIds.length > 0) {
    const { data: servedOrders } = await supabase
      .from('orders')
      .select('id')
      .eq('restaurant_id', auth.staff.restaurantId)
      .eq('status', 'served')
      .in('table_session_id', paidSessionIds);

    const orderIds = (servedOrders ?? []).map((o) => o.id);
    if (orderIds.length > 0) {
      const { data: items } = await supabase
        .from('order_items')
        .select('item_name, quantity, line_total_paise')
        .in('order_id', orderIds);

      for (const item of items ?? []) {
        const entry = topItemsMap.get(item.item_name) ?? {
          name: item.item_name,
          quantity: 0,
          revenuePaise: 0,
        };
        entry.quantity += item.quantity;
        entry.revenuePaise += item.line_total_paise;
        topItemsMap.set(item.item_name, entry);
      }
    }
  }

  const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) =>
    b.date.localeCompare(a.date)
  );
  const topItems = Array.from(topItemsMap.values())
    .sort((a, b) => b.revenuePaise - a.revenuePaise)
    .slice(0, 10);

  return NextResponse.json({
    range: {
      from: fromDate,
      to: toDate,
      timezone: 'Asia/Kolkata',
      days: bounds.days,
    },
    summary: {
      invoiceCount: payments.length,
      subtotalPaise,
      cgstPaise,
      sgstPaise,
      gstPaise,
      totalPaise,
      cashCount,
      cashTotalPaise,
      onlineCount,
      onlineTotalPaise,
      cancelledOrdersCount: cancelledOrdersCount ?? 0,
      refundRequiredCount: (refundAlerts ?? []).length,
      refundRequiredPaise: (refundAlerts ?? []).reduce(
        (sum, r) => sum + r.total_paise,
        0
      ),
    },
    dailyBreakdown,
    topItems,
  });
}
