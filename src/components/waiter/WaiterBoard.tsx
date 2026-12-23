'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatINR } from '@/lib/money';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { OrderStatus, StaffRole } from '@/lib/validation';

interface WaiterOrderItem {
  id: string;
  itemName: string;
  quantity: number;
  note: string | null;
}

interface WaiterOrder {
  id: string;
  tableSessionId: string;
  tableLabel: string;
  orderNumber: number;
  status: OrderStatus;
  customerNote: string | null;
  subtotalPaise: number;
  createdAt: string;
  readyAt: string | null;
  items: WaiterOrderItem[];
}

interface PendingSession {
  id: string;
  tableLabel: string;
  openedAt: string;
  orders: WaiterOrder[];
}

interface WaiterBoardProps {
  restaurantId: string;
  restaurantName: string;
  staffName: string;
  staffRole: StaffRole;
}

type PendingAction =
  | { kind: 'confirm_session'; sessionId: string; tableLabel: string; count: number }
  | { kind: 'reject_session'; sessionId: string; tableLabel: string; count: number }
  | { kind: 'cancel_order'; orderId: string; tableLabel: string; orderNumber: number };

export function WaiterBoard({
  restaurantId,
  restaurantName,
  staffName,
  staffRole,
}: WaiterBoardProps) {
  const [pendingSessions, setPendingSessions] = useState<PendingSession[]>([]);
  const [readyOrders, setReadyOrders] = useState<WaiterOrder[]>([]);
  const [inKitchenOrders, setInKitchenOrders] = useState<WaiterOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'pending' | 'ready' | 'kitchen'>('pending');
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'live' | 'polling'>('connecting');

  const [busyId, setBusyId] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const [dialogAction, setDialogAction] = useState<PendingAction | null>(null);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/waiter/overview', { cache: 'no-store' });
      const data = (await res.json()) as {
        pendingSessions?: PendingSession[];
        readyOrders?: WaiterOrder[];
        inKitchenOrders?: WaiterOrder[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? 'Could not load waiter dashboard.');
        return;
      }
      setError(null);
      setPendingSessions(data.pendingSessions ?? []);
      setReadyOrders(data.readyOrders ?? []);
      setInKitchenOrders(data.inKitchenOrders ?? []);
    } catch {
      setError('Network error while refreshing waiter desk.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/waiter/overview', { cache: 'no-store' });
        const data = (await res.json()) as {
          pendingSessions?: PendingSession[];
          readyOrders?: WaiterOrder[];
          inKitchenOrders?: WaiterOrder[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Could not load waiter dashboard.');
          return;
        }
        setError(null);
        setPendingSessions(data.pendingSessions ?? []);
        setReadyOrders(data.readyOrders ?? []);
        setInKitchenOrders(data.inKitchenOrders ?? []);
      } catch {
        if (active) setError('Network error while refreshing waiter desk.');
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
      .channel(`waiter-desk-${restaurantId}`)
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
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setRealtimeStatus('live');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('polling');
        }
      });

    const fallbackPoll = setInterval(() => {
      void fetchOverview();
    }, 10_000);

    return () => {
      clearInterval(fallbackPoll);
      void supabase.removeChannel(channel);
    };
  }, [restaurantId, fetchOverview]);

  async function handleServe(order: WaiterOrder) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyId(order.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/waiter/orders/${order.id}/serve`, {
        method: 'POST',
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not mark order served.');
        return;
      }
      setNotice(`Table ${order.tableLabel} · Order #${order.orderNumber} marked served.`);
      await fetchOverview();
    } catch {
      setError('Network error while marking served.');
    } finally {
      inFlightRef.current = false;
      setBusyId(null);
    }
  }

  async function handleDialogConfirm(reason: string) {
    if (!dialogAction || inFlightRef.current) return;
    inFlightRef.current = true;
    setError(null);
    setNotice(null);

    try {
      if (dialogAction.kind === 'confirm_session') {
        setBusyId(dialogAction.sessionId);
        const res = await fetch(`/api/waiter/sessions/${dialogAction.sessionId}/confirm`, {
          method: 'POST',
        });
        const payload = (await res.json()) as {
          error?: string;
          result?: { released_orders?: number };
        };
        if (!res.ok) {
          setError(payload.error ?? 'Could not confirm table.');
          return;
        }
        const released = payload.result?.released_orders ?? dialogAction.count;
        setNotice(`Table ${dialogAction.tableLabel} confirmed — ${released} order(s) sent to kitchen.`);
      } else if (dialogAction.kind === 'reject_session') {
        setBusyId(dialogAction.sessionId);
        const res = await fetch(`/api/waiter/sessions/${dialogAction.sessionId}/reject`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        });
        const payload = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(payload.error ?? 'Could not reject table visit.');
          return;
        }
        setNotice(`Table ${dialogAction.tableLabel} pending visit rejected and closed.`);
      } else {
        setBusyId(dialogAction.orderId);
        const res = await fetch(`/api/waiter/orders/${dialogAction.orderId}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        });
        const payload = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(payload.error ?? 'Could not cancel order.');
          return;
        }
        setNotice(`Table ${dialogAction.tableLabel} · Order #${dialogAction.orderNumber} cancelled.`);
      }
      setDialogAction(null);
      await fetchOverview();
    } catch {
      setError('Network error. Please refresh and check the order status.');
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
              {restaurantName} · Waiter
            </p>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-stone-900">Waiter Desk</h1>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  realtimeStatus === 'live'
                    ? 'bg-emerald-100 text-emerald-800'
                    : realtimeStatus === 'polling'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-stone-100 text-stone-600'
                }`}
              >
                {realtimeStatus === 'live'
                  ? '● Live'
                  : realtimeStatus === 'polling'
                    ? '● Syncing (10s)'
                    : 'Connecting…'}
              </span>
            </div>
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

        <div className="mx-auto mt-3 grid max-w-6xl grid-cols-3 gap-1.5 md:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`rounded-xl px-2 py-2 text-xs font-bold ${
              activeTab === 'pending' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            Confirm ({pendingSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ready')}
            className={`rounded-xl px-2 py-2 text-xs font-bold ${
              activeTab === 'ready' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            Ready ({readyOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('kitchen')}
            className={`rounded-xl px-2 py-2 text-xs font-bold ${
              activeTab === 'kitchen' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            Active ({inKitchenOrders.length})
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4">
        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="py-12 text-center text-sm text-stone-500">Loading waiter desk…</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {/* Pending Table Confirmations */}
            <section className={`${activeTab === 'pending' ? 'block' : 'hidden'} md:block`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-900">Confirm First Order</h2>
                <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                  {pendingSessions.length}
                </span>
              </div>

              {pendingSessions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center text-xs text-stone-500">
                  No tables awaiting confirmation
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingSessions.map((session) => {
                    const sessionSubtotal = session.orders.reduce(
                      (sum, o) => sum + o.subtotalPaise,
                      0
                    );
                    return (
                      <article
                        key={session.id}
                        className="rounded-2xl border border-amber-300 bg-white p-4 shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-base font-extrabold text-stone-900">
                              Table {session.tableLabel}
                            </p>
                            <p className="text-xs text-amber-800">
                              {session.orders.length} pending order(s) · {formatINR(sessionSubtotal)}
                            </p>
                          </div>
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                            Hidden from kitchen
                          </span>
                        </div>

                        <div className="mt-3 space-y-2.5 border-t border-stone-100 pt-3">
                          {session.orders.map((order) => (
                            <div key={order.id} className="rounded-xl bg-stone-50 p-2.5 text-xs">
                              <p className="font-bold text-stone-800">Order #{order.orderNumber}</p>
                              <ul className="mt-1 space-y-1">
                                {order.items.map((item) => (
                                  <li key={item.id} className="text-stone-700">
                                    <span className="font-semibold">{item.quantity}×</span> {item.itemName}
                                    {item.note && (
                                      <span className="block text-[11px] text-amber-800">
                                        Note: {item.note}
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                              {order.customerNote && (
                                <p className="mt-1 text-[11px] font-medium text-amber-900">
                                  Order note: {order.customerNote}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={busyId === session.id}
                            onClick={() =>
                              setDialogAction({
                                kind: 'reject_session',
                                sessionId: session.id,
                                tableLabel: session.tableLabel,
                                count: session.orders.length,
                              })
                            }
                            className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                          >
                            Reject Fake
                          </button>
                          <button
                            type="button"
                            disabled={busyId === session.id}
                            onClick={() =>
                              setDialogAction({
                                kind: 'confirm_session',
                                sessionId: session.id,
                                tableLabel: session.tableLabel,
                                count: session.orders.length,
                              })
                            }
                            className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            Confirm &amp; Send
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Ready to Serve */}
            <section className={`${activeTab === 'ready' ? 'block' : 'hidden'} md:block`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-900">Ready to Serve</h2>
                <span className="rounded-full bg-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                  {readyOrders.length}
                </span>
              </div>

              {readyOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center text-xs text-stone-500">
                  No orders ready to serve
                </div>
              ) : (
                <div className="space-y-3">
                  {readyOrders.map((order) => (
                    <article
                      key={order.id}
                      className="rounded-2xl border border-emerald-300 bg-white p-4 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-base font-extrabold text-stone-900">
                          Table {order.tableLabel}
                        </p>
                        <span className="text-xs font-semibold text-stone-500">
                          Order #{order.orderNumber}
                        </span>
                      </div>

                      <ul className="mt-2.5 space-y-1 border-t border-stone-100 pt-2.5 text-sm">
                        {order.items.map((item) => (
                          <li key={item.id} className="text-stone-800">
                            <span className="font-bold">{item.quantity}×</span> {item.itemName}
                            {item.note && (
                              <span className="block text-xs text-amber-800">Note: {item.note}</span>
                            )}
                          </li>
                        ))}
                      </ul>

                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            setDialogAction({
                              kind: 'cancel_order',
                              orderId: order.id,
                              tableLabel: order.tableLabel,
                              orderNumber: order.orderNumber,
                            })
                          }
                          className="rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => void handleServe(order)}
                          className="flex-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {busyId === order.id ? 'Updating…' : 'Mark Served'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* In Kitchen (cancel unserved if dish unavailable) */}
            <section className={`${activeTab === 'kitchen' ? 'block' : 'hidden'} md:block`}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-900">In Kitchen</h2>
                <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-bold text-stone-700">
                  {inKitchenOrders.length}
                </span>
              </div>

              {inKitchenOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center text-xs text-stone-500">
                  No orders in kitchen
                </div>
              ) : (
                <div className="space-y-3">
                  {inKitchenOrders.map((order) => (
                    <article
                      key={order.id}
                      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-extrabold text-stone-900">
                            Table {order.tableLabel} · #{order.orderNumber}
                          </p>
                          <p className="text-[11px] uppercase tracking-wide text-stone-500">
                            {order.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            setDialogAction({
                              kind: 'cancel_order',
                              orderId: order.id,
                              tableLabel: order.tableLabel,
                              orderNumber: order.orderNumber,
                            })
                          }
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          Cancel Order
                        </button>
                      </div>

                      <ul className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-700">
                        {order.items.map((item) => (
                          <li key={item.id}>
                            <span className="font-semibold">{item.quantity}×</span> {item.itemName}
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={dialogAction !== null}
        title={
          dialogAction?.kind === 'confirm_session'
            ? `Confirm Table ${dialogAction.tableLabel}?`
            : dialogAction?.kind === 'reject_session'
              ? `Reject Table ${dialogAction.tableLabel}?`
              : `Cancel Order #${dialogAction?.orderNumber ?? ''}?`
        }
        description={
          dialogAction?.kind === 'confirm_session'
            ? `This confirms the table visit and releases all ${dialogAction.count} pending order(s) to the kitchen.`
            : dialogAction?.kind === 'reject_session'
              ? `This cancels all ${dialogAction.count} pending order(s) and closes the unconfirmed table session.`
              : `Cancelling an unserved order removes it from the bill so billing isn't blocked. Served orders cannot be cancelled.`
        }
        confirmLabel={
          dialogAction?.kind === 'confirm_session'
            ? 'Confirm & Send'
            : dialogAction?.kind === 'reject_session'
              ? 'Reject & Close'
              : 'Cancel Order'
        }
        confirmVariant={dialogAction?.kind === 'confirm_session' ? 'success' : 'danger'}
        requireReason={dialogAction?.kind !== 'confirm_session'}
        reasonLabel={
          dialogAction?.kind === 'reject_session'
            ? 'Rejection reason'
            : 'Cancellation reason'
        }
        reasonPlaceholder={
          dialogAction?.kind === 'reject_session'
            ? 'e.g. No guests seated at this table'
            : 'e.g. Dish sold out in kitchen'
        }
        busy={busyId !== null}
        onCancel={() => setDialogAction(null)}
        onConfirm={handleDialogConfirm}
      />
    </div>
  );
}
