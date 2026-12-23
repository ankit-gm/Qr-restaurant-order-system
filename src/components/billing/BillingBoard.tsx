'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatINR } from '@/lib/money';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { PaymentMethod, PaymentStatus, StaffRole, TableSessionStatus } from '@/lib/validation';

interface GstBreakdownView {
  subtotalPaise: number;
  gstRatePercent: number;
  cgstRatePercent: number;
  sgstRatePercent: number;
  cgstPaise: number;
  sgstPaise: number;
  gstPaise: number;
  totalPaise: number;
}

interface BillingSession {
  id: string;
  tableLabel: string;
  status: TableSessionStatus;
  confirmed: boolean;
  openedAt: string;
  billingStartedAt: string | null;
  servedCount: number;
  unservedCount: number;
  cancelledCount: number;
  pendingPayments: number;
  canStartBilling: boolean;
  breakdown: GstBreakdownView;
}

interface RecentPayment {
  id: string;
  tableLabel: string;
  method: PaymentMethod;
  status: PaymentStatus;
  invoiceNumber: string | null;
  financialYear: string | null;
  totalPaise: number;
  needsRefund: boolean;
  refundReason: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface BillingBoardProps {
  restaurantId: string;
  restaurantName: string;
  staffName: string;
  staffRole: StaffRole;
}

type BillingAction =
  | { kind: 'start'; session: BillingSession }
  | { kind: 'reopen'; session: BillingSession }
  | { kind: 'cash'; session: BillingSession };

export function BillingBoard({
  restaurantId,
  restaurantName,
  staffName,
  staffRole,
}: BillingBoardProps) {
  const [sessions, setSessions] = useState<BillingSession[]>([]);
  const [payments, setPayments] = useState<RecentPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; invoicePaymentId?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialogAction, setDialogAction] = useState<BillingAction | null>(null);
  const inFlightRef = useRef(false);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/billing/overview', { cache: 'no-store' });
      const data = (await res.json()) as {
        activeSessions?: BillingSession[];
        recentPayments?: RecentPayment[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? 'Could not load billing desk.');
        return;
      }
      setError(null);
      setSessions(data.activeSessions ?? []);
      setPayments(data.recentPayments ?? []);
    } catch {
      setError('Network error while refreshing billing desk.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/billing/overview', { cache: 'no-store' });
        const data = (await res.json()) as {
          activeSessions?: BillingSession[];
          recentPayments?: RecentPayment[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Could not load billing desk.');
          return;
        }
        setError(null);
        setSessions(data.activeSessions ?? []);
        setPayments(data.recentPayments ?? []);
      } catch {
        if (active) setError('Network error while refreshing billing desk.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`billing-desk-${restaurantId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` },
        () => {
          void fetchOverview();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'table_sessions', filter: `restaurant_id=eq.${restaurantId}` },
        () => {
          void fetchOverview();
        }
      )
      .subscribe();

    const fallbackPoll = setInterval(() => {
      void fetchOverview();
    }, 10_000);

    return () => {
      clearInterval(fallbackPoll);
      void supabase.removeChannel(channel);
    };
  }, [restaurantId, fetchOverview]);

  async function handleConfirmAction(reason: string) {
    if (!dialogAction || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyId(dialogAction.session.id);
    setError(null);
    setNotice(null);

    try {
      const { kind, session } = dialogAction;
      if (kind === 'start') {
        const res = await fetch(`/api/billing/sessions/${session.id}/start`, {
          method: 'POST',
        });
        const payload = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(payload.error ?? 'Could not lock table for billing.');
          return;
        }
        setNotice({
          text: `Table ${session.tableLabel} is locked for billing. New orders are paused.`,
        });
      } else if (kind === 'reopen') {
        const res = await fetch(`/api/billing/sessions/${session.id}/reopen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        });
        const payload = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(payload.error ?? 'Could not reopen table.');
          return;
        }
        setNotice({
          text: `Table ${session.tableLabel} reopened. Any pending online attempts were marked failed.`,
        });
      } else {
        const res = await fetch(`/api/billing/sessions/${session.id}/cash`, {
          method: 'POST',
        });
        const payload = (await res.json()) as {
          error?: string;
          result?: { payment_id?: string; invoice_number?: string };
        };
        if (!res.ok) {
          setError(payload.error ?? 'Could not record cash payment.');
          return;
        }
        setNotice({
          text: `Table ${session.tableLabel} settled by cash — Invoice ${payload.result?.invoice_number ?? ''}.`,
          invoicePaymentId: payload.result?.payment_id,
        });
      }

      setDialogAction(null);
      await fetchOverview();
    } catch {
      setError('Network error. Please refresh before retrying to avoid duplicates.');
    } finally {
      inFlightRef.current = false;
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              {restaurantName} · Billing
            </p>
            <h1 className="text-lg font-bold text-stone-900">Bills &amp; GST Invoices</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-stone-500 sm:inline">
              {staffName} ({staffRole})
            </span>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Refresh
            </button>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4">
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            <span>{notice.text}</span>
            {notice.invoicePaymentId && (
              <Link
                href={`/billing/invoice/${notice.invoicePaymentId}`}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
              >
                Open / Print Invoice →
              </Link>
            )}
          </div>
        )}

        <section>
          <h2 className="mb-3 text-sm font-bold text-stone-900">
            Active Tables ({sessions.length})
          </h2>

          {loading ? (
            <p className="py-10 text-center text-sm text-stone-500">Loading active tables…</p>
          ) : sessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-8 text-center text-sm text-stone-500">
              No active table visits right now.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {sessions.map((session) => (
                <article
                  key={session.id}
                  className={`rounded-2xl border bg-white p-4 shadow-sm ${
                    session.status === 'billing' ? 'border-amber-400 ring-1 ring-amber-200' : 'border-stone-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-extrabold text-stone-900">
                        Table {session.tableLabel}
                      </p>
                      <p className="text-xs text-stone-500">
                        {session.servedCount} served · {session.unservedCount} unserved
                        {session.cancelledCount > 0 ? ` · ${session.cancelledCount} cancelled` : ''}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        session.status === 'billing'
                          ? 'bg-amber-100 text-amber-900'
                          : session.canStartBilling
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {session.status === 'billing'
                        ? 'Locked for billing'
                        : session.canStartBilling
                          ? 'Ready to bill'
                          : 'In progress'}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 rounded-xl bg-stone-50 p-3 text-xs text-stone-700">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{formatINR(session.breakdown.subtotalPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>CGST ({session.breakdown.cgstRatePercent}%)</span>
                      <span>{formatINR(session.breakdown.cgstPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST ({session.breakdown.sgstRatePercent}%)</span>
                      <span>{formatINR(session.breakdown.sgstPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                      <span>Total</span>
                      <span>{formatINR(session.breakdown.totalPaise, { showDecimals: true })}</span>
                    </div>
                  </div>

                  {session.status === 'open' ? (
                    <button
                      type="button"
                      disabled={!session.canStartBilling || busyId === session.id}
                      onClick={() => setDialogAction({ kind: 'start', session })}
                      className="mt-4 w-full rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {session.unservedCount > 0
                        ? `Waiting for ${session.unservedCount} unserved order(s)`
                        : session.servedCount === 0
                          ? 'No served orders yet'
                          : 'Lock Table & Start Billing'}
                    </button>
                  ) : (
                    <div className="mt-4 space-y-2">
                      <button
                        type="button"
                        disabled={busyId === session.id}
                        onClick={() => setDialogAction({ kind: 'cash', session })}
                        className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
                      >
                        Mark Cash Paid ({formatINR(session.breakdown.totalPaise, { showDecimals: true })})
                      </button>
                      <p className="text-center text-[11px] text-stone-500">
                        Guests can also pay online (Razorpay test mode) from their phone while locked.
                      </p>
                      <button
                        type="button"
                        disabled={busyId === session.id}
                        onClick={() => setDialogAction({ kind: 'reopen', session })}
                        className="w-full rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                      >
                        Reopen Table
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Recent Payments & Invoices */}
        <section>
          <h2 className="mb-3 text-sm font-bold text-stone-900">Recent Payments &amp; Invoices</h2>
          {payments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center text-xs text-stone-500">
              No payments recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Invoice</th>
                    <th className="px-4 py-2.5 font-semibold">Table</th>
                    <th className="px-4 py-2.5 font-semibold">Method</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {payments.map((payment) => (
                    <tr key={payment.id}>
                      <td className="px-4 py-3 font-mono text-stone-800">
                        {payment.invoiceNumber ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-semibold text-stone-800">
                        {payment.tableLabel}
                      </td>
                      <td className="px-4 py-3 uppercase text-stone-600">
                        {payment.method}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            payment.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : payment.status === 'refund_required'
                                ? 'bg-red-100 text-red-800'
                                : payment.status === 'failed'
                                  ? 'bg-stone-200 text-stone-700'
                                  : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {payment.status.replace('_', ' ')}
                        </span>
                        {payment.refundReason && (
                          <p className="mt-0.5 text-[11px] text-red-700">
                            {payment.refundReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-stone-900">
                        {formatINR(payment.totalPaise, { showDecimals: true })}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {payment.invoiceNumber ? (
                          <Link
                            href={`/billing/invoice/${payment.id}`}
                            className="font-semibold text-amber-700 hover:underline"
                          >
                            Print Invoice
                          </Link>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <ConfirmDialog
        open={dialogAction !== null}
        title={
          dialogAction?.kind === 'start'
            ? `Lock Table ${dialogAction.session.tableLabel} for billing?`
            : dialogAction?.kind === 'reopen'
              ? `Reopen Table ${dialogAction.session.tableLabel}?`
              : `Confirm Cash Payment — Table ${dialogAction?.session.tableLabel ?? ''}`
        }
        description={
          dialogAction?.kind === 'start'
            ? `This pauses new customer orders so the bill total (${formatINR(dialogAction.session.breakdown.totalPaise, { showDecimals: true })}) cannot change during payment.`
            : dialogAction?.kind === 'reopen'
              ? `This unlocks the table for more orders and marks any pending online payment attempts as failed.`
              : `Record ${formatINR(dialogAction?.session.breakdown.totalPaise ?? 0, { showDecimals: true })} received in cash? This closes the table visit and issues a sequential GST invoice.`
        }
        confirmLabel={
          dialogAction?.kind === 'start'
            ? 'Lock & Start Billing'
            : dialogAction?.kind === 'reopen'
              ? 'Reopen Table'
              : 'Mark Cash Paid'
        }
        confirmVariant={dialogAction?.kind === 'cash' ? 'success' : 'primary'}
        optionalReason={dialogAction?.kind === 'reopen'}
        reasonLabel="Reopen reason"
        reasonPlaceholder="e.g. Guest wants to order dessert"
        busy={busyId !== null}
        onCancel={() => setDialogAction(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
