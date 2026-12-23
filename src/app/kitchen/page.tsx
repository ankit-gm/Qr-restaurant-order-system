import { Suspense } from 'react';
import { KitchenBoard } from '@/components/kitchen/KitchenBoard';
import { requireStaffPage } from '@/lib/auth';

async function KitchenContent() {
  const staff = await requireStaffPage(['kitchen', 'admin'], '/kitchen');

  return (
    <KitchenBoard
      restaurantId={staff.restaurantId}
      restaurantName={staff.restaurantName}
      staffName={staff.name}
      staffRole={staff.role}
    />
  );
}

export default function KitchenPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Checking kitchen access…</p>
        </main>
      }
    >
      <KitchenContent />
    </Suspense>
  );
}
