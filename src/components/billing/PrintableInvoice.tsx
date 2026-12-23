'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatINR } from '@/lib/money';
import type { PaymentMethod } from '@/lib/validation';

export interface PrintableInvoiceData {
  paymentId: string;
  invoiceNumber: string;
  financialYear: string | null;
  paidAt: string | null;
  method: PaymentMethod;
  razorpayPaymentId: string | null;
  restaurantName: string;
  legalName: string;
  address: string | null;
  gstin: string | null;
  tableLabel: string;
  subtotalPaise: number;
  gstRatePercent: number;
  cgstRatePercent: number;
  sgstRatePercent: number;
  cgstPaise: number;
  sgstPaise: number;
  gstPaise: number;
  totalPaise: number;
  items: Array<{
    id: string;
    itemName: string;
    unitPricePaise: number;
    quantity: number;
    lineTotalPaise: number;
  }>;
}

export type PrintLayout = 'thermal' | 'a4';

export function PrintableInvoice({ invoice }: { invoice: PrintableInvoiceData }) {
  const [layout, setLayout] = useState<PrintLayout>('thermal');

  const formattedDate = invoice.paidAt
    ? new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(invoice.paidAt))
    : '—';

  const pageCss =
    layout === 'thermal'
      ? '@media print { @page { size: 80mm auto; margin: 3mm; } body { background: #fff !important; } }'
      : '@media print { @page { size: A4 portrait; margin: 14mm; } body { background: #fff !important; } }';

  return (
    <div className="min-h-screen bg-stone-100 py-6 print:bg-white print:py-0">
      <style>{pageCss}</style>

      {/* Screen-only toolbar */}
      <div className="mx-auto mb-5 flex max-w-2xl flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <Link
          href="/billing"
          className="text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          ← Back to Billing
        </Link>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-stone-200 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setLayout('thermal')}
              className={`rounded-lg px-3 py-1.5 transition ${
                layout === 'thermal'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              80mm Receipt
            </button>
            <button
              type="button"
              onClick={() => setLayout('a4')}
              className={`rounded-lg px-3 py-1.5 transition ${
                layout === 'a4'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              A4 Tax Invoice
            </button>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800"
          >
            Print Invoice
          </button>
        </div>
      </div>

      {/* Invoice sheet */}
      {layout === 'thermal' ? (
        <article className="mx-auto w-[80mm] max-w-full bg-white p-4 font-mono text-[11px] leading-4 text-black shadow-sm print:m-0 print:w-full print:p-0 print:shadow-none">
          <header className="border-b border-dashed border-black pb-2.5 text-center">
            <p className="text-sm font-bold uppercase tracking-wide">
              {invoice.legalName}
            </p>
            {invoice.address && (
              <p className="mt-1 text-[10px] leading-3.5">{invoice.address}</p>
            )}
            <p className="mt-1 text-[10px] font-semibold">
              GSTIN: {invoice.gstin ?? 'Not configured'}
            </p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-widest">
              Tax Invoice
            </p>
          </header>

          <section className="space-y-0.5 border-b border-dashed border-black py-2 text-[10px]">
            <div className="flex justify-between">
              <span>Invoice No:</span>
              <span className="font-bold">{invoice.invoiceNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>Date (IST):</span>
              <span>{formattedDate}</span>
            </div>
            <div className="flex justify-between">
              <span>Table:</span>
              <span>{invoice.tableLabel}</span>
            </div>
            <div className="flex justify-between">
              <span>Payment:</span>
              <span className="uppercase">{invoice.method}</span>
            </div>
            {invoice.razorpayPaymentId && (
              <div className="flex justify-between">
                <span>Txn ID:</span>
                <span>{invoice.razorpayPaymentId}</span>
              </div>
            )}
          </section>

          <section className="border-b border-dashed border-black py-2">
            <div className="mb-1 flex justify-between text-[10px] font-bold">
              <span>Item (Qty)</span>
              <span>Amount</span>
            </div>
            <div className="space-y-1">
              {invoice.items.map((item) => (
                <div key={item.id} className="flex justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words">
                      {item.itemName} × {item.quantity}
                    </p>
                    <p className="text-[9px] text-neutral-600">
                      @ {formatINR(item.unitPricePaise, { showDecimals: true })}
                    </p>
                  </div>
                  <span className="shrink-0">
                    {formatINR(item.lineTotalPaise, { showDecimals: true })}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-0.5 border-b border-dashed border-black py-2 text-[10px]">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatINR(invoice.subtotalPaise, { showDecimals: true })}</span>
            </div>
            <div className="flex justify-between">
              <span>CGST @ {invoice.cgstRatePercent}%</span>
              <span>{formatINR(invoice.cgstPaise, { showDecimals: true })}</span>
            </div>
            <div className="flex justify-between">
              <span>SGST @ {invoice.sgstRatePercent}%</span>
              <span>{formatINR(invoice.sgstPaise, { showDecimals: true })}</span>
            </div>
            <div className="flex justify-between">
              <span>Total GST ({invoice.gstRatePercent}%)</span>
              <span>{formatINR(invoice.gstPaise, { showDecimals: true })}</span>
            </div>
            <div className="mt-1 flex justify-between border-t border-black pt-1 text-xs font-bold">
              <span>GRAND TOTAL</span>
              <span>{formatINR(invoice.totalPaise, { showDecimals: true })}</span>
            </div>
          </section>

          <footer className="pt-2.5 text-center text-[10px]">
            <p className="font-semibold">Thank you for dining with us!</p>
            <p className="mt-0.5 text-[9px]">FY {invoice.financialYear ?? '—'}</p>
          </footer>
        </article>
      ) : (
        <article className="mx-auto w-full max-w-[210mm] rounded-2xl bg-white p-10 text-stone-900 shadow-sm print:m-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
          <header className="flex items-start justify-between border-b-2 border-stone-900 pb-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {invoice.legalName}
              </h1>
              {invoice.address && (
                <p className="mt-1 max-w-md text-sm text-stone-600">
                  {invoice.address}
                </p>
              )}
              <p className="mt-2 text-sm font-semibold text-stone-800">
                GSTIN: <span className="font-mono">{invoice.gstin ?? 'Not configured'}</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-800">
                Tax Invoice
              </p>
              <p className="mt-1 font-mono text-lg font-bold">
                {invoice.invoiceNumber}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                Financial Year: {invoice.financialYear ?? '—'}
              </p>
            </div>
          </header>

          <section className="mt-6 grid grid-cols-3 gap-4 rounded-xl bg-stone-50 p-4 text-sm print:border print:border-stone-200 print:bg-white">
            <div>
              <p className="text-xs font-semibold uppercase text-stone-500">
                Date &amp; Time (IST)
              </p>
              <p className="mt-0.5 font-medium">{formattedDate}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-stone-500">
                Table
              </p>
              <p className="mt-0.5 font-medium">Table {invoice.tableLabel}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-stone-500">
                Payment Mode
              </p>
              <p className="mt-0.5 font-medium uppercase">{invoice.method}</p>
              {invoice.razorpayPaymentId && (
                <p className="font-mono text-xs text-stone-500">
                  {invoice.razorpayPaymentId}
                </p>
              )}
            </div>
          </section>

          <table className="mt-8 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-stone-300 text-left text-xs uppercase text-stone-600">
                <th className="py-2.5 pr-4">#</th>
                <th className="py-2.5 pr-4">Description</th>
                <th className="py-2.5 px-4 text-right">Qty</th>
                <th className="py-2.5 px-4 text-right">Rate</th>
                <th className="py-2.5 pl-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {invoice.items.map((item, idx) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4 text-stone-500">{idx + 1}</td>
                  <td className="py-3 pr-4 font-medium">{item.itemName}</td>
                  <td className="py-3 px-4 text-right">{item.quantity}</td>
                  <td className="py-3 px-4 text-right">
                    {formatINR(item.unitPricePaise, { showDecimals: true })}
                  </td>
                  <td className="py-3 pl-4 text-right font-semibold">
                    {formatINR(item.lineTotalPaise, { showDecimals: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-8 flex justify-end">
            <div className="w-full max-w-xs space-y-2 text-sm">
              <div className="flex justify-between text-stone-700">
                <span>Taxable Subtotal</span>
                <span>{formatINR(invoice.subtotalPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between text-stone-700">
                <span>CGST @ {invoice.cgstRatePercent}%</span>
                <span>{formatINR(invoice.cgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between text-stone-700">
                <span>SGST @ {invoice.sgstRatePercent}%</span>
                <span>{formatINR(invoice.sgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between text-stone-700">
                <span>Total GST ({invoice.gstRatePercent}%)</span>
                <span>{formatINR(invoice.gstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between border-t-2 border-stone-900 pt-3 text-base font-bold text-stone-900">
                <span>Grand Total</span>
                <span>{formatINR(invoice.totalPaise, { showDecimals: true })}</span>
              </div>
            </div>
          </div>

          <footer className="mt-12 border-t border-stone-200 pt-4 text-center text-xs text-stone-500">
            <p className="font-medium text-stone-700">
              Thank you for dining at {invoice.restaurantName}!
            </p>
            <p className="mt-1">
              This is a computer-generated GST tax invoice. CGST and SGST are
              computed separately at half the applicable GST rate.
            </p>
          </footer>
        </article>
      )}
    </div>
  );
}
