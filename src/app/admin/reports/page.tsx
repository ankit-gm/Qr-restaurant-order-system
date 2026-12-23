import { Suspense } from 'react';
import { ReportsDashboard } from '@/components/admin/ReportsDashboard';
import { requireStaffPage } from '@/lib/auth';

async function ReportsContent() {
  const staff = await requireStaffPage(['admin'], '/admin/reports');
  return (
    <ReportsDashboard
      restaurantName={staff.restaurantName}
      staffName={staff.name}
    />
  );
}

export default function ReportsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Checking admin access…</p>
        </main>
      }
    >
      <ReportsContent />
    </Suspense>
  );
}
