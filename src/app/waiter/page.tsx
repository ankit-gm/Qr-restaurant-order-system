import { Suspense } from 'react';
import { WaiterBoard } from '@/components/waiter/WaiterBoard';
import { requireStaffPage } from '@/lib/auth';

async function WaiterContent() {
  const staff = await requireStaffPage(['waiter', 'admin'], '/waiter');

  return (
    <WaiterBoard
      restaurantId={staff.restaurantId}
      restaurantName={staff.restaurantName}
      staffName={staff.name}
      staffRole={staff.role}
    />
  );
}

export default function WaiterPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
          <p className="text-sm text-stone-500">Checking waiter access…</p>
        </main>
      }
    >
      <WaiterContent />
    </Suspense>
  );
}
