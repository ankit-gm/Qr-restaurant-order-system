import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ paymentId: string }> }
) {
  const auth = await requireStaffApi(['billing', 'admin']);
  if (!auth.ok) return auth.response;

  const { paymentId } = await context.params;
  if (!uuidSchema.safeParse(paymentId).success) {
    return NextResponse.json({ error: 'Invalid payment ID.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();

  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .select(
      'id, restaurant_id, table_session_id, method, status, financial_year, invoice_number, restaurant_gstin, subtotal_paise, gst_rate_percent, cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise, razorpay_payment_id, paid_at'
    )
    .eq('id', paymentId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .maybeSingle();

  if (paymentError || !payment) {
    return NextResponse.json({ error: 'Invoice not found.' }, { status: 404 });
  }

  if (!payment.invoice_number) {
    return NextResponse.json(
      { error: 'No invoice has been issued for this payment.' },
      { status: 409 }
    );
  }

  const [{ data: restaurant }, { data: session }, { data: orders }] =
    await Promise.all([
      supabase
        .from('restaurants')
        .select('name, legal_name, address')
        .eq('id', payment.restaurant_id)
        .maybeSingle(),
      supabase
        .from('table_sessions')
        .select('table_id')
        .eq('id', payment.table_session_id)
        .maybeSingle(),
      supabase
        .from('orders')
        .select('id, order_number')
        .eq('table_session_id', payment.table_session_id)
        .eq('status', 'served')
        .order('order_number', { ascending: true }),
    ]);

  const orderIds = (orders ?? []).map((o) => o.id);
  const [{ data: table }, { data: items }] = await Promise.all([
    session?.table_id
      ? supabase
          .from('tables')
          .select('label')
          .eq('id', session.table_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    orderIds.length > 0
      ? supabase
          .from('order_items')
          .select('id, item_name, unit_price_paise, quantity, line_total_paise')
          .in('order_id', orderIds)
      : Promise.resolve({ data: [] }),
  ]);

  return NextResponse.json({
    invoice: {
      paymentId: payment.id,
      invoiceNumber: payment.invoice_number,
      financialYear: payment.financial_year,
      paidAt: payment.paid_at,
      method: payment.method,
      status: payment.status,
      razorpayPaymentId: payment.razorpay_payment_id,
      restaurantName: restaurant?.name ?? auth.staff.restaurantName,
      legalName: restaurant?.legal_name ?? restaurant?.name ?? auth.staff.restaurantName,
      address: restaurant?.address ?? null,
      gstin: payment.restaurant_gstin,
      tableLabel: table?.label ?? '?',
      subtotalPaise: payment.subtotal_paise,
      gstRatePercent: Number(payment.gst_rate_percent),
      cgstRatePercent: Number(payment.cgst_rate_percent),
      sgstRatePercent: Number(payment.sgst_rate_percent),
      cgstPaise: payment.cgst_paise,
      sgstPaise: payment.sgst_paise,
      gstPaise: payment.gst_paise,
      totalPaise: payment.total_paise,
      items: (items ?? []).map((i) => ({
        id: i.id,
        itemName: i.item_name,
        unitPricePaise: i.unit_price_paise,
        quantity: i.quantity,
        lineTotalPaise: i.line_total_paise,
      })),
    },
  });
}
