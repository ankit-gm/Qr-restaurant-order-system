import { Suspense } from 'react';
import { CustomerOrderApp } from '@/components/customer/CustomerOrderApp';

interface TableOrderPageProps {
  params: Promise<{ qrToken: string }>;
}

async function TableOrderContent({ params }: TableOrderPageProps) {
  const { qrToken } = await params;
  return <CustomerOrderApp qrToken={qrToken} />;
}

export default function TableOrderPage(props: TableOrderPageProps) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
          <p className="text-sm text-stone-500">Loading table menu…</p>
        </main>
      }
    >
      <TableOrderContent params={props.params} />
    </Suspense>
  );
}
