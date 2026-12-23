import { Suspense } from 'react';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { requireStaffPage } from '@/lib/auth';

async function AdminContent() {
  const staff = await requireStaffPage(['admin'], '/admin');
  return (
    <AdminDashboard
      restaurantName={staff.restaurantName}
      staffName={staff.name}
    />
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Checking admin access…</p>
        </main>
      }
    >
      <AdminContent />
    </Suspense>
  );
}
