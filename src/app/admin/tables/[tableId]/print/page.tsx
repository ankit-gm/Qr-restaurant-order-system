import { Suspense } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { z } from 'zod';
import { PrintCardButton } from '@/components/admin/PrintCardButton';
import { requireStaffPage } from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();

interface PrintQrPageProps {
  params: Promise<{ tableId: string }>;
}

async function PrintQrContent({ params }: PrintQrPageProps) {
  const { tableId } = await params;
  const staff = await requireStaffPage(['admin'], `/admin/tables/${tableId}/print`);

  if (!uuidSchema.safeParse(tableId).success) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6 text-center">
        <p className="text-sm font-semibold text-red-700">Invalid table ID.</p>
        <Link href="/admin" className="mt-4 text-xs font-semibold text-amber-700 hover:underline">
          ← Back to Admin
        </Link>
      </main>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: table } = await supabase
    .from('tables')
    .select('id, label, qr_token')
    .eq('id', tableId)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle();

  if (!table) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6 text-center">
        <p className="text-sm font-semibold text-stone-700">Table not found.</p>
        <Link href="/admin" className="mt-4 text-xs font-semibold text-amber-700 hover:underline">
          ← Back to Admin
        </Link>
      </main>
    );
  }

  const qrUrl = `${getAppUrl()}/t/${table.qr_token}`;
  const svg = await QRCode.toString(qrUrl, {
    type: 'svg',
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  return (
    <div className="min-h-screen bg-stone-100 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-6 flex max-w-md items-center justify-between px-4 print:hidden">
        <Link href="/admin" className="text-sm font-medium text-stone-600 hover:text-stone-900">
          ← Back to Admin
        </Link>
        <PrintCardButton />
      </div>

      <article className="mx-auto max-w-sm rounded-3xl border-2 border-stone-900 bg-white p-8 text-center shadow-sm print:shadow-none">
        <p className="text-xs font-bold uppercase tracking-widest text-amber-700">
          {staff.restaurantName}
        </p>
        <h1 className="mt-2 text-3xl font-extrabold text-stone-900">
          Table {table.label}
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Scan to view menu &amp; order
        </p>
        <div
          className="mx-auto mt-6 w-64"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <p className="mt-4 text-xs font-medium text-stone-500">
          No app download or login needed
        </p>
      </article>
    </div>
  );
}

export default function PrintQrPage(props: PrintQrPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center p-6">
          <p className="text-sm text-stone-500">Preparing table QR card…</p>
        </main>
      }
    >
      <PrintQrContent params={props.params} />
    </Suspense>
  );
}
