'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { calculateGstBreakdown, formatINR } from '@/lib/money';
import type { OrderStatus } from '@/lib/validation';

interface DemoMenuItem {
  id: string;
  category: string;
  name: string;
  description: string;
  pricePaise: number;
  isVeg: boolean;
}

interface DemoOrderItem {
  id: string;
  itemName: string;
  unitPricePaise: number;
  quantity: number;
  note: string;
  lineTotalPaise: number;
}

interface DemoOrder {
  id: string;
  orderNumber: number;
  status: OrderStatus;
  customerNote: string;
  subtotalPaise: number;
  createdAt: string;
  items: DemoOrderItem[];
}

interface CartEntry {
  quantity: number;
  note: string;
}

// Mirrors supabase/seed.sql (browser memory only — never touches Supabase).
const SEEDED_MENU: DemoMenuItem[] = [
  { id: 's1', category: 'Starters', name: 'Paneer Tikka', description: 'Char-grilled cottage cheese marinated in spiced yogurt with mint chutney.', pricePaise: 27900, isVeg: true },
  { id: 's2', category: 'Starters', name: 'Crispy Corn Pepper', description: 'Golden sweet corn tossed with crushed black pepper, curry leaves, and lime.', pricePaise: 21900, isVeg: true },
  { id: 's3', category: 'Starters', name: 'Chicken 65', description: 'Classic South Indian spiced fried chicken bites with green chillies.', pricePaise: 29900, isVeg: false },
  { id: 's4', category: 'Starters', name: 'Hara Bhara Kebab', description: 'Spinach, green pea, and potato patties seared crisp on the griddle.', pricePaise: 23900, isVeg: true },
  { id: 'm1', category: 'Mains', name: 'Butter Chicken', description: 'Tandoori chicken simmered in a velvety tomato-cashew butter gravy.', pricePaise: 36900, isVeg: false },
  { id: 'm2', category: 'Mains', name: 'Dal Makhani', description: 'Slow-simmered black lentils finished with butter and fresh cream.', pricePaise: 26900, isVeg: true },
  { id: 'm3', category: 'Mains', name: 'Kadai Paneer', description: 'Cottage cheese and bell peppers cooked with freshly pounded kadai masala.', pricePaise: 31900, isVeg: true },
  { id: 'm4', category: 'Mains', name: 'Malabar Chicken Curry', description: 'Coastal Kerala coconut curry tempered with mustard seeds and curry leaves.', pricePaise: 35900, isVeg: false },
  { id: 'b1', category: 'Breads & Rice', name: 'Garlic Butter Naan', description: 'Tandoor-baked leavened flatbread brushed with garlic butter.', pricePaise: 7900, isVeg: true },
  { id: 'b2', category: 'Breads & Rice', name: 'Tandoori Roti', description: 'Whole wheat flatbread baked crisp in the clay oven.', pricePaise: 4900, isVeg: true },
  { id: 'b3', category: 'Breads & Rice', name: 'Hyderabadi Veg Biryani', description: 'Fragrant basmati rice layered with spiced vegetables, saffron, and mint.', pricePaise: 28900, isVeg: true },
  { id: 'b4', category: 'Breads & Rice', name: 'Chicken Dum Biryani', description: 'Slow-cooked aromatic basmati rice with tender marinated chicken and raita.', pricePaise: 34900, isVeg: false },
  { id: 'd1', category: 'Beverages', name: 'Masala Chai', description: 'Assam tea brewed with ginger, cardamom, and whole milk.', pricePaise: 6900, isVeg: true },
  { id: 'd2', category: 'Beverages', name: 'Fresh Lime Soda', description: 'Chilled lime sparkling drink — sweet, salted, or mixed.', pricePaise: 8900, isVeg: true },
  { id: 'd3', category: 'Beverages', name: 'Mango Lassi', description: 'Thick yogurt smoothie blended with Alphonso mango pulp.', pricePaise: 12900, isVeg: true },
  { id: 'z1', category: 'Desserts', name: 'Gulab Jamun (2 pcs)', description: 'Warm khoya dumplings soaked in saffron-cardamom syrup.', pricePaise: 11900, isVeg: true },
];

const GST_RATE = 5;

const ORDER_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending_confirmation', label: 'Confirming' },
  { key: 'new', label: 'Sent' },
  { key: 'cooking', label: 'Cooking' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

const STATUS_BADGE: Record<OrderStatus, { label: string; className: string }> = {
  pending_confirmation: { label: 'Awaiting waiter confirmation', className: 'bg-amber-100 text-amber-900' },
  new: { label: 'Sent to kitchen', className: 'bg-sky-100 text-sky-900' },
  cooking: { label: 'Cooking', className: 'bg-orange-100 text-orange-900' },
  ready: { label: 'Ready to serve', className: 'bg-emerald-100 text-emerald-900' },
  served: { label: 'Served', className: 'bg-stone-200 text-stone-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-800' },
};

export function CustomerDemoApp() {
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [customerNote, setCustomerNote] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [tableConfirmed, setTableConfirmed] = useState(false);
  const [billingLocked, setBillingLocked] = useState(false);
  const [orders, setOrders] = useState<DemoOrder[]>([]);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(SEEDED_MENU.map((i) => i.category)))],
    []
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SEEDED_MENU.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [selectedCategory, vegOnly, search]);

  const cartItems = useMemo(() => {
    const byId = new Map(SEEDED_MENU.map((i) => [i.id, i]));
    return Object.entries(cart)
      .map(([id, entry]) => {
        const item = byId.get(id);
        return item ? { item, ...entry } : null;
      })
      .filter((x): x is { item: DemoMenuItem; quantity: number; note: string } => x !== null);
  }, [cart]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, e) => sum + e.quantity, 0),
    [cartItems]
  );

  const cartSubtotalPaise = useMemo(
    () => cartItems.reduce((sum, e) => sum + e.item.pricePaise * e.quantity, 0),
    [cartItems]
  );

  const cartGstPreview = useMemo(
    () => calculateGstBreakdown(cartSubtotalPaise, GST_RATE),
    [cartSubtotalPaise]
  );

  const billSubtotalPaise = useMemo(
    () =>
      orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((sum, o) => sum + o.subtotalPaise, 0),
    [orders]
  );

  const billEstimate = useMemo(
    () => calculateGstBreakdown(billSubtotalPaise, GST_RATE),
    [billSubtotalPaise]
  );

  const allServedOrEmpty =
    orders.length > 0 &&
    orders.every((o) => o.status === 'served' || o.status === 'cancelled');

  function updateQuantity(itemId: string, delta: number) {
    setBannerMsg(null);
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
    setCart((prev) => {
      const current = prev[itemId];
      if (!current) return prev;
      return { ...prev, [itemId]: { ...current, note } };
    });
  }

  function handlePlaceDemoOrder() {
    if (cartItems.length === 0 || billingLocked) return;

    const orderNumber = orders.length + 1;
    const status: OrderStatus = tableConfirmed ? 'new' : 'pending_confirmation';
    const items: DemoOrderItem[] = cartItems.map((entry, idx) => ({
      id: `oi-${orderNumber}-${idx}`,
      itemName: entry.item.name,
      unitPricePaise: entry.item.pricePaise,
      quantity: entry.quantity,
      note: entry.note.trim(),
      lineTotalPaise: entry.item.pricePaise * entry.quantity,
    }));

    const newOrder: DemoOrder = {
      id: `demo-order-${orderNumber}`,
      orderNumber,
      status,
      customerNote: customerNote.trim(),
      subtotalPaise: cartSubtotalPaise,
      createdAt: new Date().toISOString(),
      items,
    };

    setOrders((prev) => [newOrder, ...prev]);
    setCart({});
    setCustomerNote('');
    setCartOpen(false);
    setActiveTab('orders');
    setBannerMsg(
      status === 'pending_confirmation'
        ? `Demo Order #${orderNumber} placed! Waiting for waiter confirmation (simulated).`
        : `Demo Order #${orderNumber} sent straight to kitchen (simulated).`
    );
  }

  function simulateConfirmTable() {
    setTableConfirmed(true);
    setOrders((prev) =>
      prev.map((o) =>
        o.status === 'pending_confirmation' ? { ...o, status: 'new' } : o
      )
    );
    setBannerMsg('Simulated: Waiter confirmed your table — all pending orders released to kitchen.');
  }

  function simulateAdvanceOrder(orderId: string, next: OrderStatus) {
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: next } : o))
    );
  }

  function simulateResetDemo() {
    setOrders([]);
    setCart({});
    setCustomerNote('');
    setTableConfirmed(false);
    setBillingLocked(false);
    setBannerMsg('Demo state cleared.');
    setActiveTab('menu');
  }

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-stone-50 pb-28">
      {/* Persistent local demo banner */}
      <div className="bg-stone-900 px-4 py-2 text-center text-[11px] font-medium text-amber-200">
        <strong>LOCAL DEMO PREVIEW</strong> — Browser memory only. Nothing is saved
        to Supabase or charged on Razorpay.{' '}
        <Link href="/" className="underline hover:text-white">
          Home
        </Link>
      </div>

      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 px-4 pb-3 pt-4 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              Spice Route Kitchen
            </p>
            <h1 className="text-lg font-bold text-stone-900">
              Table T1 <span className="text-xs font-normal text-stone-500">(Demo)</span>
            </h1>
          </div>
          <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`rounded-lg px-3 py-1.5 transition ${
                activeTab === 'menu' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              Menu
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`rounded-lg px-3 py-1.5 transition ${
                activeTab === 'orders' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              Orders{orders.length ? ` (${orders.length})` : ''}
            </button>
          </div>
        </div>

        {billingLocked && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            Simulated billing lock active — new orders are paused. Go to Orders to
            reopen or reset the demo.
          </div>
        )}
      </header>

      {bannerMsg && (
        <div
          role="status"
          className="mx-4 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
        >
          {bannerMsg}
        </div>
      )}

      {activeTab === 'menu' ? (
        <main className="px-4 pt-3">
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
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-stone-500">
                        {item.description}
                      </p>
                      <p className="mt-2 text-sm font-bold text-stone-900">
                        {formatINR(item.pricePaise)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-end">
                      {qty === 0 ? (
                        <button
                          type="button"
                          disabled={billingLocked}
                          onClick={() => updateQuantity(item.id, 1)}
                          className="rounded-lg border border-amber-700 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="flex items-center rounded-lg bg-amber-700 text-white">
                          <button
                            type="button"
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
                            disabled={billingLocked}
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
            <h2 className="text-sm font-bold text-stone-900">Your Demo Orders</h2>
            <button
              type="button"
              onClick={simulateResetDemo}
              className="text-xs font-semibold text-stone-500 hover:text-stone-900"
            >
              Reset Demo
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
              No demo orders yet. Add dishes from the Menu tab and place an order!
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {!tableConfirmed && orders.some((o) => o.status === 'pending_confirmation') && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs">
                  <p className="font-semibold text-amber-900">
                    Demo control: First order awaits waiter confirmation (hidden from kitchen).
                  </p>
                  <button
                    type="button"
                    onClick={simulateConfirmTable}
                    className="mt-2 rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white hover:bg-amber-800"
                  >
                    Simulate: Waiter Confirms Table
                  </button>
                </div>
              )}

              {orders.map((order) => {
                const badge = STATUS_BADGE[order.status];
                const stepIdx = ORDER_STEPS.findIndex((s) => s.key === order.status);
                const nextStatus: OrderStatus | null =
                  order.status === 'new'
                    ? 'cooking'
                    : order.status === 'cooking'
                      ? 'ready'
                      : order.status === 'ready'
                        ? 'served'
                        : null;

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
                              idx <= stepIdx ? 'font-semibold text-stone-800' : 'text-stone-400'
                            }`}
                          >
                            {step.label}
                          </p>
                        </div>
                      ))}
                    </div>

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

                    {nextStatus && (
                      <button
                        type="button"
                        onClick={() => simulateAdvanceOrder(order.id, nextStatus)}
                        className="mt-3 w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                      >
                        Simulate: Mark {nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1)}
                      </button>
                    )}
                  </article>
                );
              })}

              <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs shadow-sm">
                <p className="font-bold text-stone-900">Running Bill Estimate (Demo)</p>
                <div className="mt-2 space-y-1 text-stone-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatINR(billEstimate.subtotalPaise, { showDecimals: true })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>CGST ({billEstimate.cgstRatePercent}%)</span>
                    <span>{formatINR(billEstimate.cgstPaise, { showDecimals: true })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST ({billEstimate.sgstRatePercent}%)</span>
                    <span>{formatINR(billEstimate.sgstPaise, { showDecimals: true })}</span>
                  </div>
                  <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                    <span>{billingLocked ? 'Final Bill Total' : 'Estimated Total'}</span>
                    <span>{formatINR(billEstimate.totalPaise, { showDecimals: true })}</span>
                  </div>
                </div>

                {allServedOrEmpty && !billingLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setBillingLocked(true);
                      setBannerMsg('Simulated: Staff locked the table for billing. Menu ordering is now paused.');
                    }}
                    className="mt-3 w-full rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800"
                  >
                    Simulate: Lock Table for Billing
                  </button>
                )}

                {billingLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setBillingLocked(false);
                      setBannerMsg('Simulated: Table reopened for more orders.');
                    }}
                    className="mt-3 w-full rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Simulate: Reopen Table
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      )}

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

      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-900">Your Demo Cart</h2>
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
                <div key={item.id} className="rounded-xl border border-stone-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900">{item.name}</p>
                      <p className="text-xs text-stone-500">{formatINR(item.pricePaise * quantity)}</p>
                    </div>
                    <div className="flex items-center rounded-lg bg-amber-700 text-white">
                      <button type="button" onClick={() => updateQuantity(item.id, -1)} className="px-2.5 py-1 text-sm font-bold">
                        −
                      </button>
                      <span className="min-w-5 text-center text-xs font-bold">{quantity}</span>
                      <button type="button" onClick={() => updateQuantity(item.id, 1)} className="px-2.5 py-1 text-sm font-bold">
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
              <label htmlFor="demo-note" className="block text-xs font-semibold text-stone-700">
                Note for the kitchen (optional)
              </label>
              <textarea
                id="demo-note"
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
                <span>Subtotal</span>
                <span>{formatINR(cartGstPreview.subtotalPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between">
                <span>CGST ({cartGstPreview.cgstRatePercent}%)</span>
                <span>{formatINR(cartGstPreview.cgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST ({cartGstPreview.sgstRatePercent}%)</span>
                <span>{formatINR(cartGstPreview.sgstPaise, { showDecimals: true })}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                <span>Estimated Total</span>
                <span>{formatINR(cartGstPreview.totalPaise, { showDecimals: true })}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePlaceDemoOrder}
              className="mt-4 w-full rounded-2xl bg-amber-700 px-4 py-3.5 text-sm font-bold text-white transition hover:bg-amber-800"
            >
              Place Demo Order (Local Only)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
