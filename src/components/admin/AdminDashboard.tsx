'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatINR, formatInvoiceNumber, getIndianFinancialYear } from '@/lib/money';
import { STAFF_ROLES, type StaffRole } from '@/lib/validation';

interface MenuItemView {
  id: string;
  category: string;
  name: string;
  description: string;
  pricePaise: number;
  imageUrl: string | null;
  isVeg: boolean;
  isAvailable: boolean;
  sortOrder: number;
}

interface TableView {
  id: string;
  label: string;
  capacity: number;
  qrToken: string;
  qrUrl: string;
  isActive: boolean;
}

interface StaffView {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
}

interface RestaurantSettings {
  id: string;
  name: string;
  currency: string;
  gstRatePercent: number;
  gstin: string | null;
  legalName: string | null;
  address: string | null;
  invoicePrefix: string;
}

interface AdminDashboardProps {
  restaurantName: string;
  staffName: string;
}

type AdminTab = 'menu' | 'tables' | 'staff' | 'refunds' | 'settings';

interface RefundAlertView {
  id: string;
  tableLabel: string;
  status: 'refund_required' | 'refunded';
  needsRefund: boolean;
  totalPaise: number;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  refundReason: string | null;
  paidAt: string | null;
  flaggedAt: string | null;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function AdminDashboard({ restaurantName, staffName }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('menu');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [menuItems, setMenuItems] = useState<MenuItemView[]>([]);
  const [tables, setTables] = useState<TableView[]>([]);
  const [staffList, setStaffList] = useState<StaffView[]>([]);
  const [currentStaffId, setCurrentStaffId] = useState<string | null>(null);
  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [refunds, setRefunds] = useState<RefundAlertView[]>([]);
  const [refundAlertsCount, setRefundAlertsCount] = useState(0);
  const [qrVersion, setQrVersion] = useState(0);

  // Menu form state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemCategory, setItemCategory] = useState('Starters');
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemVeg, setItemVeg] = useState(true);
  const [itemAvailable, setItemAvailable] = useState(true);
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingMenu, setSavingMenu] = useState(false);

  // Table form state
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState('4');
  const [creatingTable, setCreatingTable] = useState(false);

  // Staff form state
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('waiter');
  const [creatingStaff, setCreatingStaff] = useState(false);

  // Settings form state
  const [settingsName, setSettingsName] = useState('');
  const [settingsLegalName, setSettingsLegalName] = useState('');
  const [settingsAddress, setSettingsAddress] = useState('');
  const [settingsGstin, setSettingsGstin] = useState('');
  const [settingsGstRate, setSettingsGstRate] = useState('5');
  const [settingsPrefix, setSettingsPrefix] = useState('SRK');
  const [savingSettings, setSavingSettings] = useState(false);

  // Confirm dialogs
  const [rotateTarget, setRotateTarget] = useState<TableView | null>(null);
  const [deleteMenuTarget, setDeleteMenuTarget] = useState<MenuItemView | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<StaffView | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundAlertView | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const inFlightRef = useRef(false);

  const loadAll = useCallback(async () => {
    try {
      const [menuRes, tablesRes, staffRes, settingsRes, refundsRes] = await Promise.all([
        fetch('/api/admin/menu', { cache: 'no-store' }),
        fetch('/api/admin/tables', { cache: 'no-store' }),
        fetch('/api/admin/staff', { cache: 'no-store' }),
        fetch('/api/admin/settings', { cache: 'no-store' }),
        fetch('/api/admin/refunds', { cache: 'no-store' }),
      ]);

      if (!menuRes.ok || !tablesRes.ok || !staffRes.ok || !settingsRes.ok || !refundsRes.ok) {
        setError('Could not load all admin data. Check your login and Supabase setup.');
        return;
      }

      const menuData = (await menuRes.json()) as { items: MenuItemView[] };
      const tablesData = (await tablesRes.json()) as { tables: TableView[] };
      const staffData = (await staffRes.json()) as {
        currentStaffId: string;
        staff: StaffView[];
      };
      const settingsData = (await settingsRes.json()) as {
        restaurant: RestaurantSettings;
        refundAlertsCount: number;
      };
      const refundsData = (await refundsRes.json()) as { refunds: RefundAlertView[] };

      setMenuItems(menuData.items);
      setTables(tablesData.tables);
      setStaffList(staffData.staff);
      setCurrentStaffId(staffData.currentStaffId);
      setSettings(settingsData.restaurant);
      setRefunds(refundsData.refunds);
      setRefundAlertsCount(settingsData.refundAlertsCount);

      setSettingsName(settingsData.restaurant.name);
      setSettingsLegalName(settingsData.restaurant.legalName ?? '');
      setSettingsAddress(settingsData.restaurant.address ?? '');
      setSettingsGstin(settingsData.restaurant.gstin ?? '');
      setSettingsGstRate(String(settingsData.restaurant.gstRatePercent));
      setSettingsPrefix(settingsData.restaurant.invoicePrefix);
      setError(null);
    } catch {
      setError('Network error while loading admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!active) return;
      await loadAll();
    })();
    return () => {
      active = false;
    };
  }, [loadAll]);

  const activeAdminCount = staffList.filter(
    (m) => m.role === 'admin' && m.isActive
  ).length;

  function resetMenuForm() {
    setEditingItemId(null);
    setItemCategory('Starters');
    setItemName('');
    setItemDesc('');
    setItemPrice('');
    setItemVeg(true);
    setItemAvailable(true);
    setItemImageUrl('');
  }

  function startEditItem(item: MenuItemView) {
    setEditingItemId(item.id);
    setItemCategory(item.category);
    setItemName(item.name);
    setItemDesc(item.description);
    setItemPrice((item.pricePaise / 100).toFixed(2).replace(/\.00$/, ''));
    setItemVeg(item.isVeg);
    setItemAvailable(item.isAvailable);
    setItemImageUrl(item.imageUrl ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleImageUpload(file: File | undefined) {
    if (!file) return;
    setError(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Only JPEG, PNG, and WebP image files are allowed.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Image must be 5 MB or smaller.');
      return;
    }

    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/admin/menu/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !data.imageUrl) {
        setError(data.error ?? 'Could not upload image.');
        return;
      }
      setItemImageUrl(data.imageUrl);
      setNotice('Image uploaded. Save the menu item to apply it.');
    } catch {
      setError('Network error while uploading image.');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSaveMenuItem(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const priceNum = Number(itemPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError('Enter a valid non-negative price in ₹.');
      return;
    }

    setSavingMenu(true);
    try {
      const payload = {
        category: itemCategory,
        name: itemName,
        description: itemDesc,
        priceRupees: priceNum,
        isVeg: itemVeg,
        isAvailable: itemAvailable,
        imageUrl: itemImageUrl.trim() || null,
      };
      const url = editingItemId
        ? `/api/admin/menu/${editingItemId}`
        : '/api/admin/menu';
      const method = editingItemId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not save menu item.');
        return;
      }
      setNotice(
        editingItemId
          ? 'Menu item updated. Existing open orders keep their snapshotted price.'
          : 'Menu item added.'
      );
      resetMenuForm();
      await loadAll();
    } catch {
      setError('Network error while saving menu item.');
    } finally {
      setSavingMenu(false);
    }
  }

  async function handleToggleAvailability(item: MenuItemView) {
    setError(null);
    const res = await fetch(`/api/admin/menu/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Could not update availability.');
      return;
    }
    await loadAll();
  }

  async function handleDeleteMenuItem() {
    if (!deleteMenuTarget || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/menu/${deleteMenuTarget.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not delete menu item.');
        return;
      }
      setNotice(`Deleted ${deleteMenuTarget.name}.`);
      setDeleteMenuTarget(null);
      await loadAll();
    } finally {
      inFlightRef.current = false;
      setBusyAction(false);
    }
  }

  async function handleCreateTable(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreatingTable(true);
    try {
      const res = await fetch('/api/admin/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: newTableLabel,
          capacity: Number(newTableCapacity) || 4,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not create table.');
        return;
      }
      setNewTableLabel('');
      setNewTableCapacity('4');
      setNotice('Table created with a random QR token.');
      await loadAll();
    } finally {
      setCreatingTable(false);
    }
  }

  async function handleToggleTableActive(table: TableView) {
    setError(null);
    const res = await fetch(`/api/admin/tables/${table.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !table.isActive }),
    });
    if (!res.ok) {
      setError('Could not update table status.');
      return;
    }
    await loadAll();
  }

  async function handleRotateQr() {
    if (!rotateTarget || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/tables/${rotateTarget.id}/rotate-qr`, {
        method: 'POST',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not regenerate QR token.');
        return;
      }
      setNotice(
        `Table ${rotateTarget.label} QR token regenerated. The previous printed QR code no longer works.`
      );
      setQrVersion((v) => v + 1);
      setRotateTarget(null);
      await loadAll();
    } finally {
      inFlightRef.current = false;
      setBusyAction(false);
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreatingStaff(true);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newStaffName,
          email: newStaffEmail,
          password: newStaffPassword,
          role: newStaffRole,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not create staff account.');
        return;
      }
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      setNewStaffRole('waiter');
      setNotice('Staff account created securely on the server.');
      await loadAll();
    } finally {
      setCreatingStaff(false);
    }
  }

  async function handleUpdateStaffRole(member: StaffView, role: StaffRole) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/staff/${member.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Could not update staff role.');
      return;
    }
    setNotice(`Updated ${member.name}'s role to ${role}.`);
    await loadAll();
  }

  async function handleToggleStaffActive(member: StaffView) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/staff/${member.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !member.isActive }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Could not update staff status.');
      return;
    }
    setNotice(
      !member.isActive
        ? `${member.name} reactivated.`
        : `${member.name} deactivated — access blocked immediately.`
    );
    setDeactivateTarget(null);
    await loadAll();
  }

  async function handleMarkRefunded(note: string) {
    if (!refundTarget || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/refunds/${refundTarget.id}/mark-refunded`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not mark payment refunded.');
        return;
      }
      setNotice('Marked as refunded manually (no automatic refund was sent).');
      setRefundTarget(null);
      await loadAll();
    } finally {
      inFlightRef.current = false;
      setBusyAction(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: settingsName,
          legalName: settingsLegalName || null,
          address: settingsAddress || null,
          gstin: settingsGstin.trim().toUpperCase() || null,
          gstRatePercent: Number(settingsGstRate),
          invoicePrefix: settingsPrefix.trim().toUpperCase(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not update restaurant settings.');
        return;
      }
      setNotice(
        'Settings saved. GST rate and GSTIN changes apply only to new table visits and new invoices.'
      );
      await loadAll();
    } finally {
      setSavingSettings(false);
    }
  }

  let invoicePreview = 'SRK/26-27/00001';
  try {
    invoicePreview = formatInvoiceNumber(
      settingsPrefix.trim().toUpperCase() || 'SRK',
      getIndianFinancialYear(),
      1
    );
  } catch {
    invoicePreview = 'Invalid prefix (1–4 A–Z / 0–9)';
  }

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700">
              {settings?.name ?? restaurantName} · Admin
            </p>
            <h1 className="text-lg font-bold text-stone-900">Admin Console</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link href="/kitchen" className="rounded-lg border border-stone-200 px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
              Kitchen
            </Link>
            <Link href="/waiter" className="rounded-lg border border-stone-200 px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
              Waiter
            </Link>
            <Link href="/billing" className="rounded-lg border border-stone-200 px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
              Billing
            </Link>
            <Link href="/admin/reports" className="rounded-lg border border-stone-200 px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
              Reports
            </Link>
            <span className="hidden text-stone-500 md:inline">{staffName}</span>
            <LogoutButton />
          </div>
        </div>

        <nav className="mx-auto mt-3 flex max-w-6xl gap-2 overflow-x-auto pb-0.5">
          {(
            [
              ['menu', 'Menu'],
              ['tables', 'Tables & QR'],
              ['staff', 'Staff'],
              ['refunds', refundAlertsCount > 0 ? `Refunds (${refundAlertsCount})` : 'Refunds'],
              ['settings', 'GST & Settings'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setError(null);
              }}
              className={`shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === key
                  ? 'bg-amber-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-4">
        {refundAlertsCount > 0 && (
          <div className="flex items-center justify-between rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-900">
            <span>
              {refundAlertsCount} payment(s) flagged for manual refund (late online capture).
            </span>
            <button
              type="button"
              onClick={() => setTab('refunds')}
              className="text-xs font-bold underline"
            >
              Review Refunds
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="py-12 text-center text-sm text-stone-500">Loading admin console…</p>
        ) : tab === 'menu' ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleSaveMenuItem}
              className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-1"
            >
              <h2 className="text-sm font-bold text-stone-900">
                {editingItemId ? 'Edit Menu Item' : 'Add Menu Item'}
              </h2>
              <p className="text-xs text-stone-500">
                Price changes apply only to new orders — open and past orders keep
                their snapshotted price.
              </p>

              <input
                type="text"
                required
                value={itemCategory}
                onChange={(e) => setItemCategory(e.target.value)}
                placeholder="Category (e.g. Starters)"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Dish name"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <textarea
                rows={2}
                value={itemDesc}
                onChange={(e) => setItemDesc(e.target.value)}
                placeholder="Short description"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="Price in ₹ (e.g. 249)"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />

              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  Dish Image (JPEG, PNG, or WebP · max 5 MB)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingImage}
                  onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                  className="mt-1 block w-full text-xs text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-800"
                />
                {uploadingImage && (
                  <p className="mt-1 text-xs text-stone-500">Uploading…</p>
                )}
                {itemImageUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={itemImageUrl}
                      alt="Preview"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setItemImageUrl('')}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Remove image
                    </button>
                  </div>
                )}
              </div>

              <div className="flex gap-4 text-xs font-medium text-stone-700">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={itemVeg}
                    onChange={(e) => setItemVeg(e.target.checked)}
                  />
                  Vegetarian
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={itemAvailable}
                    onChange={(e) => setItemAvailable(e.target.checked)}
                  />
                  Available
                </label>
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={savingMenu || uploadingImage}
                  className="flex-1 rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {savingMenu ? 'Saving…' : editingItemId ? 'Save Changes' : 'Add Dish'}
                </button>
                {editingItemId && (
                  <button
                    type="button"
                    onClick={resetMenuForm}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="space-y-3 lg:col-span-2">
              {menuItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                  No menu items yet.
                </div>
              ) : (
                menuItems.map((item) => (
                  <article
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {item.imageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-12 w-12 shrink-0 rounded-xl object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-stone-900">
                          {item.name} · {formatINR(item.pricePaise)}
                        </p>
                        <p className="text-xs text-stone-500">
                          {item.category} · {item.isVeg ? 'Veg' : 'Non-veg'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void handleToggleAvailability(item)}
                        className={`rounded-full px-3 py-1 font-bold ${
                          item.isAvailable
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {item.isAvailable ? 'Available' : 'Sold Out'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditItem(item)}
                        className="rounded-lg border border-stone-300 px-2.5 py-1 font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteMenuTarget(item)}
                        className="rounded-lg border border-red-200 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50"
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        ) : tab === 'tables' ? (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateTable}
              className="flex flex-wrap items-end gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div>
                <label className="block text-xs font-semibold text-stone-700">Table Label</label>
                <input
                  type="text"
                  required
                  value={newTableLabel}
                  onChange={(e) => setNewTableLabel(e.target.value)}
                  placeholder="T7"
                  className="mt-1 w-32 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700">Seats</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={newTableCapacity}
                  onChange={(e) => setNewTableCapacity(e.target.value)}
                  className="mt-1 w-24 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={creatingTable}
                className="rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {creatingTable ? 'Adding…' : 'Add Table'}
              </button>
            </form>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {tables.map((table) => (
                <article
                  key={table.id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-lg font-extrabold text-stone-900">
                        Table {table.label}
                      </p>
                      <p className="text-xs text-stone-500">{table.capacity} seats</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleTableActive(table)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        table.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {table.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </div>

                  <div className="mt-3 flex justify-center rounded-xl bg-stone-50 p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/admin/tables/${table.id}/qr?format=svg&v=${qrVersion}-${table.qrToken.slice(0, 6)}`}
                      alt={`QR code for Table ${table.label}`}
                      className="h-36 w-36"
                    />
                  </div>

                  <p className="mt-2 truncate font-mono text-[10px] text-stone-500">
                    {table.qrUrl}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <a
                      href={`/api/admin/tables/${table.id}/qr?format=png&download=1`}
                      className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-center font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      Download PNG
                    </a>
                    <a
                      href={`/api/admin/tables/${table.id}/qr?format=svg&download=1`}
                      className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-center font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      Download SVG
                    </a>
                    <Link
                      href={`/admin/tables/${table.id}/print`}
                      className="rounded-lg bg-stone-900 px-2.5 py-1.5 text-center font-semibold text-white hover:bg-stone-800"
                    >
                      Print Card
                    </Link>
                    <button
                      type="button"
                      onClick={() => setRotateTarget(table)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Regenerate QR
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : tab === 'staff' ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleCreateStaff}
              className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-1"
            >
              <h2 className="text-sm font-bold text-stone-900">Create Staff Account</h2>
              <p className="text-xs text-stone-500">
                Created server-side using the service role key. Deactivating a
                staff member blocks access immediately.
              </p>

              <input
                type="text"
                required
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                type="email"
                required
                value={newStaffEmail}
                onChange={(e) => setNewStaffEmail(e.target.value)}
                placeholder="Email address"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newStaffPassword}
                onChange={(e) => setNewStaffPassword(e.target.value)}
                placeholder="Temporary password (min 8 chars)"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <select
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role.charAt(0).toUpperCase() + role.slice(1)}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={creatingStaff}
                className="w-full rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {creatingStaff ? 'Creating…' : 'Create Staff'}
              </button>
            </form>

            <div className="space-y-3 lg:col-span-2">
              {staffList.map((member) => {
                const isLastAdmin =
                  member.role === 'admin' && member.isActive && activeAdminCount <= 1;
                return (
                  <article
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {member.name}
                        {member.id === currentStaffId ? ' (You)' : ''}
                      </p>
                      <p className="text-xs text-stone-500">{member.email}</p>
                      {isLastAdmin && (
                        <p className="mt-1 text-[11px] font-semibold text-amber-800">
                          Last active admin — protected from deactivation or demotion
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <select
                        disabled={isLastAdmin || !member.isActive}
                        value={member.role}
                        onChange={(e) =>
                          void handleUpdateStaffRole(member, e.target.value as StaffRole)
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 font-medium disabled:opacity-50"
                      >
                        {STAFF_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>

                      {member.isActive ? (
                        <button
                          type="button"
                          disabled={isLastAdmin}
                          onClick={() => setDeactivateTarget(member)}
                          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleStaffActive(member)}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                        >
                          Reactivate
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : tab === 'refunds' ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs text-stone-600 shadow-sm">
              Late online captures (after a session was reopened, closed, settled by
              cash, or cancelled) appear here as <strong>refund_required</strong>.
              Refunds are <strong>never</strong> sent automatically — issue the
              refund in the Razorpay Dashboard first, then click{' '}
              <strong>Mark Refunded</strong> to record it here.
            </div>

            {refunds.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                No refund alerts.
              </div>
            ) : (
              refunds.map((item) => (
                <article
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm ${
                    item.status === 'refund_required'
                      ? 'border-red-300'
                      : 'border-stone-200'
                  }`}
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="text-sm font-bold text-stone-900">
                      Table {item.tableLabel} ·{' '}
                      {formatINR(item.totalPaise, { showDecimals: true })}
                    </p>
                    <p className="font-mono text-[11px] text-stone-600">
                      Order: {item.razorpayOrderId ?? '—'} · Payment:{' '}
                      {item.razorpayPaymentId ?? '—'}
                    </p>
                    {item.refundReason && (
                      <p className="text-red-800">{item.refundReason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        item.status === 'refund_required'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                    {item.status === 'refund_required' && (
                      <button
                        type="button"
                        onClick={() => setRefundTarget(item)}
                        className="rounded-lg bg-stone-900 px-3 py-1.5 font-bold text-white hover:bg-stone-800"
                      >
                        Mark Refunded
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        ) : (
          <form
            onSubmit={handleSaveSettings}
            className="max-w-xl space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
          >
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Restaurant &amp; GST Settings
              </h2>
              <p className="mt-1 text-xs text-stone-500">
                Changes to GST rate and GSTIN apply only to <strong>new</strong>{' '}
                table visits and <strong>new</strong> invoices. Open sessions and
                past invoices keep their snapshotted values.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">Display Name</label>
              <input
                type="text"
                required
                value={settingsName}
                onChange={(e) => setSettingsName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">Legal Business Name</label>
              <input
                type="text"
                value={settingsLegalName}
                onChange={(e) => setSettingsLegalName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">Address (printed on invoices)</label>
              <textarea
                rows={2}
                value={settingsAddress}
                onChange={(e) => setSettingsAddress(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700">GSTIN (15 characters)</label>
                <input
                  type="text"
                  maxLength={15}
                  value={settingsGstin}
                  onChange={(e) => setSettingsGstin(e.target.value.toUpperCase())}
                  placeholder="29ABCDE1234F1Z5"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700">GST Rate % (0–28)</label>
                <input
                  type="number"
                  required
                  min="0"
                  max="28"
                  step="0.01"
                  value={settingsGstRate}
                  onChange={(e) => setSettingsGstRate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <p className="mt-1 text-[11px] text-stone-500">
                  Split equally into CGST ({Number(settingsGstRate || 0) / 2}%) + SGST ({Number(settingsGstRate || 0) / 2}%).
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Invoice Prefix (1–4 uppercase letters/digits)
              </label>
              <input
                type="text"
                required
                maxLength={4}
                value={settingsPrefix}
                onChange={(e) => setSettingsPrefix(e.target.value.toUpperCase())}
                className="mt-1 w-32 rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm uppercase"
              />
              <p className="mt-1 text-[11px] text-stone-500">
                Sample format (≤ 16 chars): <span className="font-mono font-semibold">{invoicePreview}</span>
              </p>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {savingSettings ? 'Saving…' : 'Save Settings'}
            </button>
          </form>
        )}
      </main>

      <ConfirmDialog
        open={rotateTarget !== null}
        title={`Regenerate QR code for Table ${rotateTarget?.label ?? ''}?`}
        description="The currently printed QR code on this table will stop working immediately. You must print and replace the table card after confirming."
        confirmLabel="Regenerate QR"
        confirmVariant="danger"
        busy={busyAction}
        onCancel={() => setRotateTarget(null)}
        onConfirm={handleRotateQr}
      />

      <ConfirmDialog
        open={deleteMenuTarget !== null}
        title={`Delete ${deleteMenuTarget?.name ?? ''}?`}
        description="If this item was ordered before, deletion will be blocked — mark it Sold Out instead to preserve order history."
        confirmLabel="Delete Item"
        confirmVariant="danger"
        busy={busyAction}
        onCancel={() => setDeleteMenuTarget(null)}
        onConfirm={handleDeleteMenuItem}
      />

      <ConfirmDialog
        open={deactivateTarget !== null}
        title={`Deactivate ${deactivateTarget?.name ?? ''}?`}
        description="Their staff access will be blocked immediately and their Supabase Auth login will be banned until reactivated."
        confirmLabel="Deactivate Staff"
        confirmVariant="danger"
        busy={busyAction}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (deactivateTarget) return handleToggleStaffActive(deactivateTarget);
        }}
      />

      <ConfirmDialog
        open={refundTarget !== null}
        title={`Mark ${formatINR(refundTarget?.totalPaise ?? 0, { showDecimals: true })} refunded?`}
        description="Only confirm AFTER you have manually issued the refund inside the Razorpay Dashboard. This app never sends refunds automatically."
        confirmLabel="Mark Refunded"
        confirmVariant="primary"
        optionalReason
        reasonLabel="Refund reference / note"
        reasonPlaceholder="e.g. rfnd_Test123456 in Razorpay"
        busy={busyAction}
        onCancel={() => setRefundTarget(null)}
        onConfirm={handleMarkRefunded}
      />
    </div>
  );
}
