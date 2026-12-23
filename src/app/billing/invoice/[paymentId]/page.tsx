import { Suspense } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import {
  PrintableInvoice,
  type PrintableInvoiceData,
} from '@/components/billing/PrintableInvoice';
import { requireStaffPage } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();

interface InvoicePageProps {
  params: Promise<{ paymentId: string }>;
}

async function InvoiceContent({ params }: InvoicePageProps) {
  const { paymentId } = await params;
  const staff = await requireStaffPage(
    ['billing', 'admin'],
    `/billing/invoice/${paymentId}`
  );

  if (!uuidSchema.safeParse(paymentId).success) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-red-800">Invalid invoice ID.</p>
          <Link href="/billing" className="mt-4 inline-block text-xs font-semibold text-amber-700 hover:underline">
            ← Back to Billing
          </Link>
        </div>
      </main>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: payment } = await supabase
    .from('payments')
    .select(
      'id, restaurant_id, table_session_id, method, status, financial_year, invoice_number, restaurant_gstin, subtotal_paise, gst_rate_percent, cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise, razorpay_payment_id, paid_at'
    )
    .eq('id', paymentId)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle();

  if (!payment || !payment.invoice_number) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-stone-800">
            Invoice not found or not yet issued.
          </p>
          <Link href="/billing" className="mt-4 inline-block text-xs font-semibold text-amber-700 hover:underline">
            ← Back to Billing
          </Link>
        </div>
      </main>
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

  const invoice: PrintableInvoiceData = {
    paymentId: payment.id,
    invoiceNumber: payment.invoice_number,
    financialYear: payment.financial_year,
    paidAt: payment.paid_at,
    method: payment.method,
    razorpayPaymentId: payment.razorpay_payment_id,
    restaurantName: restaurant?.name ?? staff.restaurantName,
    legalName: restaurant?.legal_name ?? restaurant?.name ?? staff.restaurantName,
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
  };

  return <PrintableInvoice invoice={invoice} />;
}

export default function InvoicePage(props: InvoicePageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Loading invoice…</p>
        </main>
      }
    >
      <InvoiceContent params={props.params} />
    </Suspense>
  );
}
