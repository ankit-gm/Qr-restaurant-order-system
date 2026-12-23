import { Suspense } from 'react';
import { BillingBoard } from '@/components/billing/BillingBoard';
import { requireStaffPage } from '@/lib/auth';

async function BillingContent() {
  const staff = await requireStaffPage(['billing', 'admin'], '/billing');

  return (
    <BillingBoard
      restaurantId={staff.restaurantId}
      restaurantName={staff.restaurantName}
      staffName={staff.name}
      staffRole={staff.role}
    />
  );
}

export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Checking billing access…</p>
        </main>
      }
    >
      <BillingContent />
    </Suspense>
  );
}
