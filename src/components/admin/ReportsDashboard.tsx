'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { getIstDateString, shiftIstDate } from '@/lib/india-time';
import { formatINR } from '@/lib/money';

interface ReportResponse {
  range: { from: string; to: string; timezone: string; days: number };
  summary: {
    invoiceCount: number;
    subtotalPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    gstPaise: number;
    totalPaise: number;
    cashCount: number;
    cashTotalPaise: number;
    onlineCount: number;
    onlineTotalPaise: number;
    cancelledOrdersCount: number;
    refundRequiredCount: number;
    refundRequiredPaise: number;
  };
  dailyBreakdown: Array<{
    date: string;
    invoices: number;
    subtotalPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalPaise: number;
    cashPaise: number;
    onlinePaise: number;
  }>;
  topItems: Array<{
    name: string;
    quantity: number;
    revenuePaise: number;
  }>;
}

export function ReportsDashboard({
  restaurantName,
  staffName,
}: {
  restaurantName: string;
  staffName: string;
}) {
  const todayIst = getIstDateString();
  const [fromDate, setFromDate] = useState(todayIst);
  const [toDate, setToDate] = useState(todayIst);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async (from: string, to: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as ReportResponse & { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not load report.');
        return;
      }
      setReport(data);
    } catch {
      setError('Network error while loading report.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/reports?from=${encodeURIComponent(todayIst)}&to=${encodeURIComponent(todayIst)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as ReportResponse & { error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Could not load report.');
          return;
        }
        setReport(data);
      } catch {
        if (active) setError('Network error while loading report.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [todayIst]);

  function applyQuickRange(daysBack: number) {
    const end = getIstDateString();
    const start = shiftIstDate(end, -daysBack);
    setFromDate(start);
    setToDate(end);
    void loadReport(start, end);
  }

  function exportCsv() {
    if (!report) return;
    const rows = [
      ['Date (IST)', 'Invoices', 'Subtotal (INR)', 'CGST (INR)', 'SGST (INR)', 'Cash (INR)', 'Online (INR)', 'Total (INR)'],
      ...report.dailyBreakdown.map((d) => [
        d.date,
        String(d.invoices),
        (d.subtotalPaise / 100).toFixed(2),
        (d.cgstPaise / 100).toFixed(2),
        (d.sgstPaise / 100).toFixed(2),
        (d.cashPaise / 100).toFixed(2),
        (d.onlinePaise / 100).toFixed(2),
        (d.totalPaise / 100).toFixed(2),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sales-ist-${report.range.from}-to-${report.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              {restaurantName} · Reports (IST)
            </p>
            <h1 className="text-lg font-bold text-stone-900">Sales &amp; GST Reports</h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link href="/admin" className="rounded-lg border border-stone-200 px-3 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
              ← Admin
            </Link>
            <span className="hidden text-stone-500 sm:inline">{staffName}</span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4">
        <section className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700">From (IST)</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">To (IST)</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadReport(fromDate, toDate)}
              className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800"
            >
              Run Report
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button type="button" onClick={() => applyQuickRange(0)} className="rounded-lg border border-stone-300 px-2.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-50">
              Today (IST)
            </button>
            <button type="button" onClick={() => applyQuickRange(6)} className="rounded-lg border border-stone-300 px-2.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-50">
              Last 7 Days
            </button>
            <button type="button" onClick={() => applyQuickRange(29)} className="rounded-lg border border-stone-300 px-2.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-50">
              Last 30 Days
            </button>
            <button
              type="button"
              disabled={!report || report.dailyBreakdown.length === 0}
              onClick={exportCsv}
              className="rounded-lg bg-stone-900 px-3 py-1.5 font-semibold text-white hover:bg-stone-800 disabled:opacity-40"
            >
              Export CSV
            </button>
          </div>
        </section>

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-12 text-center text-sm text-stone-500">Loading IST report…</p>
        ) : report ? (
          <>
            {report.summary.refundRequiredCount > 0 && (
              <div className="flex items-center justify-between rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900">
                <span>
                  {report.summary.refundRequiredCount} payment(s) require manual refund (
                  {formatINR(report.summary.refundRequiredPaise, { showDecimals: true })}).
                </span>
                <Link href="/admin" className="text-xs font-bold underline">
                  Open Refund Alerts
                </Link>
              </div>
            )}

            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold text-stone-500">Gross Sales</p>
                <p className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatINR(report.summary.totalPaise, { showDecimals: true })}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  {report.summary.invoiceCount} paid invoice(s)
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold text-stone-500">GST Collected</p>
                <p className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatINR(report.summary.gstPaise, { showDecimals: true })}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  CGST {formatINR(report.summary.cgstPaise, { showDecimals: true })} + SGST{' '}
                  {formatINR(report.summary.sgstPaise, { showDecimals: true })}
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold text-stone-500">Cash</p>
                <p className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatINR(report.summary.cashTotalPaise, { showDecimals: true })}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  {report.summary.cashCount} invoice(s)
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold text-stone-500">Online (Razorpay)</p>
                <p className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatINR(report.summary.onlineTotalPaise, { showDecimals: true })}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  {report.summary.onlineCount} invoice(s) · {report.summary.cancelledOrdersCount} cancelled order(s)
                </p>
              </div>
            </section>

            <section className="grid gap-6 lg:grid-cols-3">
              <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm lg:col-span-2">
                <div className="border-b border-stone-200 px-4 py-3">
                  <h2 className="text-sm font-bold text-stone-900">
                    Daily Breakdown (India Standard Time)
                  </h2>
                </div>
                {report.dailyBreakdown.length === 0 ? (
                  <p className="p-6 text-center text-xs text-stone-500">
                    No paid invoices in this IST date range.
                  </p>
                ) : (
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="bg-stone-50 text-stone-500">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Date (IST)</th>
                        <th className="px-4 py-2 text-right font-semibold">Bills</th>
                        <th className="px-4 py-2 text-right font-semibold">CGST</th>
                        <th className="px-4 py-2 text-right font-semibold">SGST</th>
                        <th className="px-4 py-2 text-right font-semibold">Cash</th>
                        <th className="px-4 py-2 text-right font-semibold">Online</th>
                        <th className="px-4 py-2 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {report.dailyBreakdown.map((day) => (
                        <tr key={day.date}>
                          <td className="px-4 py-2.5 font-mono text-stone-800">{day.date}</td>
                          <td className="px-4 py-2.5 text-right">{day.invoices}</td>
                          <td className="px-4 py-2.5 text-right">{formatINR(day.cgstPaise, { showDecimals: true })}</td>
                          <td className="px-4 py-2.5 text-right">{formatINR(day.sgstPaise, { showDecimals: true })}</td>
                          <td className="px-4 py-2.5 text-right">{formatINR(day.cashPaise, { showDecimals: true })}</td>
                          <td className="px-4 py-2.5 text-right">{formatINR(day.onlinePaise, { showDecimals: true })}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-stone-900">
                            {formatINR(day.totalPaise, { showDecimals: true })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white shadow-sm">
                <div className="border-b border-stone-200 px-4 py-3">
                  <h2 className="text-sm font-bold text-stone-900">Top Selling Dishes</h2>
                </div>
                {report.topItems.length === 0 ? (
                  <p className="p-6 text-center text-xs text-stone-500">
                    No item data for this range.
                  </p>
                ) : (
                  <ul className="divide-y divide-stone-100">
                    {report.topItems.map((item) => (
                      <li key={item.name} className="flex items-center justify-between px-4 py-2.5 text-xs">
                        <div>
                          <p className="font-semibold text-stone-900">{item.name}</p>
                          <p className="text-stone-500">{item.quantity} sold</p>
                        </div>
                        <span className="font-bold text-stone-900">
                          {formatINR(item.revenuePaise, { showDecimals: true })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
