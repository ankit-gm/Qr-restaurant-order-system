'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { calculateGstBreakdown, formatINR } from '@/lib/money';
import type { OrderStatus } from '@/lib/validation';

interface MenuItem {
  id: string;
  category: string;
  name: string;
  description: string;
  pricePaise: number;
  imageUrl: string | null;
  isVeg: boolean;
}

interface MenuResponse {
  restaurant: { name: string; currency: string; gstRatePercent: number };
  table: { label: string };
  session: { id: string; status: 'open' | 'billing'; confirmed: boolean } | null;
  menuItems: MenuItem[];
}

interface StatusOrderItem {
  id: string;
  itemName: string;
  unitPricePaise: number;
  quantity: number;
  note: string | null;
  lineTotalPaise: number;
}

interface StatusOrder {
  id: string;
  orderNumber: number;
  status: OrderStatus;
  customerNote: string | null;
  subtotalPaise: number;
  cancellationReason: string | null;
  createdAt: string;
  items: StatusOrderItem[];
}

interface StatusResponse {
  table: { label: string };
  session: {
    id: string;
    status: 'open' | 'billing';
    confirmed: boolean;
    openedAt: string;
  } | null;
  orders: StatusOrder[];
  billEstimate: {
    subtotalPaise: number;
    gstRatePercent: number;
    cgstRatePercent: number;
    sgstRatePercent: number;
    cgstPaise: number;
    sgstPaise: number;
    gstPaise: number;
    totalPaise: number;
  } | null;
}

interface CartEntry {
  quantity: number;
  note: string;
}

const ORDER_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending_confirmation', label: 'Confirming' },
  { key: 'new', label: 'Sent' },
  { key: 'cooking', label: 'Cooking' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

const STATUS_BADGE: Record<OrderStatus, { label: string; className: string }> = {
  pending_confirmation: {
    label: 'Awaiting waiter confirmation',
    className: 'bg-amber-100 text-amber-900',
  },
  new: { label: 'Sent to kitchen', className: 'bg-sky-100 text-sky-900' },
  cooking: { label: 'Cooking', className: 'bg-orange-100 text-orange-900' },
  ready: { label: 'Ready to serve', className: 'bg-emerald-100 text-emerald-900' },
  served: { label: 'Served', className: 'bg-stone-200 text-stone-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-800' },
};

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function CustomerOrderApp({ qrToken }: { qrToken: string }) {
  const [menuData, setMenuData] = useState<MenuResponse | null>(null);
  const [statusData, setStatusData] = useState<StatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [customerNote, setCustomerNote] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [orderMessage, setOrderMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Kept stable across double-taps / retries until the cart is cleared or edited.
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());

  const fetchMenu = useCallback(async () => {
    const res = await fetch(
      `/api/customer/menu?token=${encodeURIComponent(qrToken)}`,
      { cache: 'no-store' }
    );
    const data = (await res.json()) as MenuResponse & { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? 'Could not load menu.');
    }
    setMenuData(data);
  }, [qrToken]);

  const fetchStatus = useCallback(async () => {
    const res = await fetch(
      `/api/customer/status?token=${encodeURIComponent(qrToken)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return;
    const data = (await res.json()) as StatusResponse;
    setStatusData(data);
    setMenuData((prev) =>
      prev
        ? {
            ...prev,
            session: data.session
              ? {
                  id: data.session.id,
                  status: data.session.status,
                  confirmed: data.session.confirmed,
                }
              : null,
          }
        : prev
    );
  }, [qrToken]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await fetchMenu();
        if (active) await fetchStatus();
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Could not load menu.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchMenu, fetchStatus]);

  // Auto-poll live status every 5 seconds while a session is open/billing.
  useEffect(() => {
    if (!menuData) return;
    const shouldPoll =
      activeTab === 'orders' || Boolean(statusData?.session);
    if (!shouldPoll) return;

    const timer = setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => clearInterval(timer);
  }, [menuData, activeTab, statusData?.session, fetchStatus]);

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set((menuData?.menuItems ?? []).map((item) => item.category))
    );
    return ['All', ...unique];
  }, [menuData]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (menuData?.menuItems ?? []).filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) {
        return false;
      }
      if (vegOnly && !item.isVeg) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [menuData, selectedCategory, vegOnly, search]);

  const cartItems = useMemo(() => {
    const byId = new Map((menuData?.menuItems ?? []).map((i) => [i.id, i]));
    return Object.entries(cart)
      .map(([id, entry]) => {
        const item = byId.get(id);
        return item ? { item, ...entry } : null;
      })
      .filter((x): x is { item: MenuItem; quantity: number; note: string } => x !== null);
  }, [cart, menuData]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.quantity, 0),
    [cartItems]
  );

  // Display-only preview; authoritative prices & totals are always calculated on the server.
  const cartSubtotalPaise = useMemo(
    () => cartItems.reduce((sum, e) => sum + e.item.pricePaise * e.quantity, 0),
    [cartItems]
  );

  const gstPreview = useMemo(() => {
    const rate = menuData?.restaurant.gstRatePercent ?? 5;
    return calculateGstBreakdown(cartSubtotalPaise, rate);
  }, [cartSubtotalPaise, menuData]);

  const isBillingLocked =
    statusData?.session?.status === 'billing' ||
    menuData?.session?.status === 'billing';

  function updateQuantity(itemId: string, delta: number) {
    setOrderMessage(null);
    idempotencyKeyRef.current = createIdempotencyKey();
    setCart((prev) => {
      const current = prev[itemId];
      const nextQty = (current?.quantity ?? 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return {
        ...prev,
        [itemId]: { quantity: Math.min(50, nextQty), note: current?.note ?? '' },
      };
    });
  }

  function updateItemNote(itemId: string, note: string) {
    idempotencyKeyRef.current = createIdempotencyKey();
    setCart((prev) => {
      const current = prev[itemId];
      if (!current) return prev;
      return { ...prev, [itemId]: { ...current, note } };
    });
  }

  async function handlePlaceOrder() {
    if (submitting || cartItems.length === 0 || isBillingLocked) return;
    setSubmitting(true);
    setOrderMessage(null);

    try {
      const response = await fetch('/api/customer/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrToken,
          idempotencyKey: idempotencyKeyRef.current,
          customerNote: customerNote.trim(),
          items: cartItems.map((entry) => ({
            menuItemId: entry.item.id,
            quantity: entry.quantity,
            note: entry.note.trim(),
          })),
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        orderNumber?: number;
        status?: OrderStatus;
        duplicate?: boolean;
      };

      if (!response.ok) {
        setOrderMessage({
          type: 'error',
          text: payload.error ?? 'Could not place order. Please try again.',
        });
        await fetchStatus();
        return;
      }

      setCart({});
      setCustomerNote('');
      setCartOpen(false);
      idempotencyKeyRef.current = createIdempotencyKey();
      setOrderMessage({
        type: 'success',
        text:
          payload.status === 'pending_confirmation'
            ? `Order #${payload.orderNumber} placed! Waiting for waiter confirmation.`
            : `Order #${payload.orderNumber} sent to the kitchen!`,
      });
      await fetchStatus();
      setActiveTab('orders');
    } catch {
      setOrderMessage({
        type: 'error',
        text: 'Network error. Tap Place Order again safely — duplicate orders are blocked.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <p className="text-sm text-stone-500">Loading menu…</p>
      </main>
    );
  }

  if (loadError || !menuData) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
            Table Unavailable
          </p>
          <h1 className="mt-2 text-xl font-bold text-stone-900">
            Could not open menu
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {loadError ?? 'Please scan a valid table QR code.'}
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-stone-50 pb-28">
      {/* Sticky header */}
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 px-4 pb-3 pt-4 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              {menuData.restaurant.name}
            </p>
            <h1 className="text-lg font-bold text-stone-900">
              Table {menuData.table.label}
            </h1>
          </div>
          <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`rounded-lg px-3 py-1.5 transition ${
                activeTab === 'menu'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              Menu
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('orders');
                void fetchStatus();
              }}
              className={`rounded-lg px-3 py-1.5 transition ${
                activeTab === 'orders'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              Orders{statusData?.orders.length ? ` (${statusData.orders.length})` : ''}
            </button>
          </div>
        </div>

        {isBillingLocked && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            Billing is in progress for this table. New orders are paused — ask
            staff to reopen if you&apos;d like to add more items.
          </div>
        )}
      </header>

      {orderMessage && (
        <div
          role="status"
          className={`mx-4 mt-3 rounded-xl border px-3.5 py-2.5 text-sm ${
            orderMessage.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {orderMessage.text}
        </div>
      )}

      {activeTab === 'menu' ? (
        <main className="px-4 pt-3">
          {/* Search & Veg toggle */}
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes…"
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                vegOnly
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-white text-stone-600'
              }`}
            >
              ● Veg
            </button>
          </div>

          {/* Categories */}
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedCategory === cat
                    ? 'bg-amber-700 text-white'
                    : 'bg-white text-stone-700 ring-1 ring-stone-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Menu list */}
          <div className="mt-4 space-y-3">
            {filteredItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
                No dishes match your filter.
              </p>
            ) : (
              filteredItems.map((item) => {
                const qty = cart[item.id]?.quantity ?? 0;
                return (
                  <article
                    key={item.id}
                    className="flex gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          title={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}
                          className={`inline-block h-2.5 w-2.5 rounded-sm border ${
                            item.isVeg
                              ? 'border-emerald-700 bg-emerald-600'
                              : 'border-red-700 bg-red-600'
                          }`}
                        />
                        <h2 className="truncate text-sm font-semibold text-stone-900">
                          {item.name}
                        </h2>
                      </div>
                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-stone-500">
                          {item.description}
                        </p>
                      )}
                      <p className="mt-2 text-sm font-bold text-stone-900">
                        {formatINR(item.pricePaise)}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-end justify-between gap-2">
                      {item.imageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          className="h-16 w-16 rounded-xl object-cover"
                        />
                      )}

                      {qty === 0 ? (
                        <button
                          type="button"
                          disabled={isBillingLocked}
                          onClick={() => updateQuantity(item.id, 1)}
                          className="rounded-lg border border-amber-700 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="flex items-center rounded-lg bg-amber-700 text-white">
                          <button
                            type="button"
                            aria-label={`Remove one ${item.name}`}
                            onClick={() => updateQuantity(item.id, -1)}
                            className="px-2.5 py-1.5 text-sm font-bold"
                          >
                            −
                          </button>
                          <span className="min-w-5 text-center text-xs font-bold">
                            {qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Add one ${item.name}`}
                            disabled={isBillingLocked}
                            onClick={() => updateQuantity(item.id, 1)}
                            className="px-2.5 py-1.5 text-sm font-bold disabled:opacity-50"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </main>
      ) : (
        <main className="px-4 pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900">Your Table Orders</h2>
            <button
              type="button"
              onClick={() => void fetchStatus()}
              className="text-xs font-semibold text-amber-700 hover:underline"
            >
              Refresh
            </button>
          </div>

          {!statusData || statusData.orders.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
              No active orders yet. Browse the menu to place your first order!
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {statusData.orders.map((order) => {
                const badge = STATUS_BADGE[order.status];
                const stepIdx = ORDER_STEPS.findIndex((s) => s.key === order.status);
                return (
                  <article
                    key={order.id}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-stone-900">
                          Order #{order.orderNumber}
                        </p>
                        <p className="text-xs text-stone-500">
                          {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {order.status !== 'cancelled' && (
                      <div className="mt-3 grid grid-cols-5 gap-1">
                        {ORDER_STEPS.map((step, idx) => (
                          <div key={step.key} className="text-center">
                            <div
                              className={`h-1.5 rounded-full ${
                                idx <= stepIdx ? 'bg-amber-600' : 'bg-stone-200'
                              }`}
                            />
                            <p
                              className={`mt-1 text-[10px] ${
                                idx <= stepIdx
                                  ? 'font-semibold text-stone-800'
                                  : 'text-stone-400'
                              }`}
                            >
                              {step.label}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {order.status === 'cancelled' && order.cancellationReason && (
                      <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
                        Reason: {order.cancellationReason}
                      </p>
                    )}

                    <ul className="mt-3 space-y-1.5 border-t border-stone-100 pt-2.5 text-xs">
                      {order.items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2">
                          <div>
                            <span className="font-semibold text-stone-800">
                              {item.quantity}× {item.itemName}
                            </span>
                            {item.note && (
                              <p className="text-[11px] text-amber-800">
                                Note: {item.note}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-medium text-stone-700">
                            {formatINR(item.lineTotalPaise)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.customerNote && (
                      <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                        Order note: {order.customerNote}
                      </p>
                    )}

                    <div className="mt-2.5 flex justify-between border-t border-stone-100 pt-2 text-xs font-bold text-stone-900">
                      <span>Subtotal</span>
                      <span>{formatINR(order.subtotalPaise)}</span>
                    </div>
                  </article>
                );
              })}

              {statusData.billEstimate && (
                <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs shadow-sm">
                  <p className="font-bold text-stone-900">Running Bill Estimate</p>
                  <div className="mt-2 space-y-1 text-stone-600">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{formatINR(statusData.billEstimate.subtotalPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>CGST ({statusData.billEstimate.cgstRatePercent}%)</span>
                      <span>{formatINR(statusData.billEstimate.cgstPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST ({statusData.billEstimate.sgstRatePercent}%)</span>
                      <span>{formatINR(statusData.billEstimate.sgstPaise, { showDecimals: true })}</span>
                    </div>
                    <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                      <span>Estimated Total</span>
                      <span>{formatINR(statusData.billEstimate.totalPaise, { showDecimals: true })}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* Sticky bottom cart bar */}
      {cartCount > 0 && activeTab === 'menu' && (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg p-3">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-amber-700 px-4 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-amber-800"
          >
            <span>
              {cartCount} {cartCount === 1 ? 'item' : 'items'} · {formatINR(cartSubtotalPaise)}
            </span>
            <span>View Cart →</span>
          </button>
        </div>
      )}

      {/* Slide-up cart drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-900">Your Cart</h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-lg px-2.5 py-1 text-sm font-medium text-stone-500 hover:bg-stone-100"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {cartItems.map(({ item, quantity, note }) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-stone-200 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900">
                        {item.name}
                      </p>
                      <p className="text-xs text-stone-500">
                        {formatINR(item.pricePaise * quantity)}
                      </p>
                    </div>
                    <div className="flex items-center rounded-lg bg-amber-700 text-white">
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, -1)}
                        className="px-2.5 py-1 text-sm font-bold"
                      >
                        −
                      </button>
                      <span className="min-w-5 text-center text-xs font-bold">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, 1)}
                        className="px-2.5 py-1 text-sm font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    maxLength={250}
                    value={note}
                    onChange={(e) => updateItemNote(item.id, e.target.value)}
                    placeholder="Add cooking note (e.g. less spicy, no onion)"
                    className="mt-2 w-full rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="mt-4">
              <label
                htmlFor="customer-note"
                className="block text-xs font-semibold text-stone-700"
              >
                Note for the kitchen (optional)
              </label>
              <textarea
                id="customer-note"
                rows={2}
                maxLength={500}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="Allergies, serving preference, etc."
                className="mt-1 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="mt-4 space-y-1 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
              <div className="flex justify-between">
                <span>Subtotal (estimate)</span>
                <span>{formatINR(gstPreview.subtotalPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between">
                <span>CGST ({gstPreview.cgstRatePercent}%)</span>
                <span>{formatINR(gstPreview.cgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST ({gstPreview.sgstRatePercent}%)</span>
                <span>{formatINR(gstPreview.sgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                <span>Estimated Total</span>
                <span>{formatINR(gstPreview.totalPaise, { showDecimals: true })}</span>
              </div>
              <p className="pt-1 text-[11px] text-stone-500">
                Final prices and taxes are verified and calculated on the server.
              </p>
            </div>

            <button
              type="button"
              disabled={submitting || isBillingLocked || cartItems.length === 0}
              onClick={handlePlaceOrder}
              className="mt-4 w-full rounded-2xl bg-amber-700 px-4 py-3.5 text-sm font-bold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Placing Order…' : 'Place Order'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
