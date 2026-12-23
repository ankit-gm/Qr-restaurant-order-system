'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { StaffRole } from '@/lib/validation';

interface KitchenOrderItem {
  id: string;
  itemName: string;
  quantity: number;
  note: string | null;
}

interface KitchenOrder {
  id: string;
  tableLabel: string;
  orderNumber: number;
  status: 'new' | 'cooking' | 'ready';
  customerNote: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cookingAt: string | null;
  readyAt: string | null;
  items: KitchenOrderItem[];
}

interface KitchenBoardProps {
  restaurantId: string;
  restaurantName: string;
  staffName: string;
  staffRole: StaffRole;
}

function getElapsedMinutes(isoDate: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 60_000));
}

export function KitchenBoard({
  restaurantId,
  restaurantName,
  staffName,
  staffRole,
}: KitchenBoardProps) {
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'live' | 'polling'>('connecting');
  const [mobileTab, setMobileTab] = useState<'new' | 'cooking' | 'ready'>('new');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/kitchen/orders', { cache: 'no-store' });
      const data = (await res.json()) as { orders?: KitchenOrder[]; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not load kitchen queue.');
        return;
      }
      setError(null);
      setOrders(data.orders ?? []);
    } catch {
      setError('Network error while refreshing kitchen queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/kitchen/orders', { cache: 'no-store' });
        const data = (await res.json()) as { orders?: KitchenOrder[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Could not load kitchen queue.');
          return;
        }
        setError(null);
        setOrders(data.orders ?? []);
      } catch {
        if (active) setError('Network error while refreshing kitchen queue.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Tick elapsed minutes every 30s.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Live Supabase Realtime subscription (authenticated staff only, RLS-scoped) + 10s fallback poll.
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`kitchen-orders-${restaurantId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        () => {
          void fetchOrders();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('live');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('polling');
        }
      });

    const fallbackPoll = setInterval(() => {
      void fetchOrders();
    }, 10_000);

    return () => {
      clearInterval(fallbackPoll);
      void supabase.removeChannel(channel);
    };
  }, [restaurantId, fetchOrders]);

  const grouped = useMemo(
    () => ({
      new: orders.filter((o) => o.status === 'new'),
      cooking: orders.filter((o) => o.status === 'cooking'),
      ready: orders.filter((o) => o.status === 'ready'),
    }),
    [orders]
  );

  async function handleAdvance(orderId: string, targetStatus: 'cooking' | 'ready') {
    setBusyOrderId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/kitchen/orders/${orderId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetStatus }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not update order status.');
        return;
      }
      await fetchOrders();
    } catch {
      setError('Network error while updating order status.');
    } finally {
      setBusyOrderId(null);
    }
  }

  const columns: Array<{
    key: 'new' | 'cooking' | 'ready';
    title: string;
    accent: string;
    nextStatus?: 'cooking' | 'ready';
    buttonLabel?: string;
    buttonClass?: string;
  }> = [
    {
      key: 'new',
      title: 'New',
      accent: 'bg-sky-600',
      nextStatus: 'cooking',
      buttonLabel: 'Start Cooking',
      buttonClass: 'bg-orange-600 hover:bg-orange-700 text-white',
    },
    {
      key: 'cooking',
      title: 'Cooking',
      accent: 'bg-orange-500',
      nextStatus: 'ready',
      buttonLabel: 'Mark Ready',
      buttonClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    },
    {
      key: 'ready',
      title: 'Ready',
      accent: 'bg-emerald-600',
    },
  ];

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              {restaurantName} · Kitchen
            </p>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-stone-900">Live Order Queue</h1>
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
              onClick={() => void fetchOrders()}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Refresh
            </button>
            <LogoutButton />
          </div>
        </div>

        {/* Mobile column tabs */}
        <div className="mx-auto mt-3 grid max-w-6xl grid-cols-3 gap-1.5 md:hidden">
          {columns.map((col) => (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileTab(col.key)}
              className={`rounded-xl px-2 py-2 text-xs font-bold transition ${
                mobileTab === col.key
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {col.title} ({grouped[col.key].length})
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-12 text-center text-sm text-stone-500">
            Loading kitchen queue…
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {columns.map((col) => {
              const colOrders = grouped[col.key];
              return (
                <section
                  key={col.key}
                  className={`${
                    mobileTab === col.key ? 'block' : 'hidden'
                  } md:block`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${col.accent}`} />
                      <h2 className="text-sm font-bold text-stone-900">
                        {col.title}
                      </h2>
                    </div>
                    <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-bold text-stone-700">
                      {colOrders.length}
                    </span>
                  </div>

                  {colOrders.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center text-xs text-stone-500">
                      No {col.title.toLowerCase()} orders
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {colOrders.map((order) => {
                        const mins = getElapsedMinutes(order.createdAt, nowMs);
                        const timerStyle =
                          mins >= 25
                            ? 'bg-red-100 text-red-800'
                            : mins >= 15
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-stone-100 text-stone-600';

                        return (
                          <article
                            key={order.id}
                            className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="text-base font-extrabold text-stone-900">
                                  Table {order.tableLabel}
                                </p>
                                <p className="text-xs text-stone-500">
                                  Order #{order.orderNumber}
                                </p>
                              </div>
                              <span
                                className={`rounded-full px-2.5 py-1 text-xs font-bold ${timerStyle}`}
                              >
                                {mins}m
                              </span>
                            </div>

                            <ul className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                              {order.items.map((item) => (
                                <li key={item.id} className="text-sm">
                                  <p className="font-semibold text-stone-900">
                                    <span className="mr-1.5 inline-block rounded bg-stone-100 px-1.5 py-0.5 text-xs font-extrabold">
                                      {item.quantity}×
                                    </span>
                                    {item.itemName}
                                  </p>
                                  {item.note && (
                                    <p className="mt-0.5 rounded-lg bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">
                                      Note: {item.note}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>

                            {order.customerNote && (
                              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                                Order note: {order.customerNote}
                              </p>
                            )}

                            {col.nextStatus && col.buttonLabel && (
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() =>
                                  void handleAdvance(order.id, col.nextStatus!)
                                }
                                className={`mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${col.buttonClass}`}
                              >
                                {busyOrderId === order.id
                                  ? 'Updating…'
                                  : col.buttonLabel}
                              </button>
                            )}

                            {col.key === 'ready' && (
                              <p className="mt-3 text-center text-xs font-medium text-emerald-700">
                                Waiting for waiter to serve
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
