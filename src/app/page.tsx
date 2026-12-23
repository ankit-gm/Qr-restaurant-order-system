export default function HomePage() {
  const routes = [
    { label: 'Customer Ordering', path: '/t/[qrToken]', phase: 'Phase 2' },
    { label: 'Staff Login', path: '/login', phase: 'Phase 2' },
    { label: 'Kitchen Queue', path: '/kitchen', phase: 'Phase 2' },
    { label: 'Waiter Desk', path: '/waiter', phase: 'Phase 3' },
    { label: 'Billing & GST Invoices', path: '/billing', phase: 'Phase 3' },
    { label: 'Admin & QR Codes', path: '/admin', phase: 'Phase 4' },
    { label: 'Reports & Razorpay', path: '/admin/reports', phase: 'Phase 5' },
  ];

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-700">
          Spice Route Kitchen
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900">
          QR Table Ordering
        </h1>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          Phase 1 foundation is set up: Next.js, TypeScript, Tailwind CSS,
          Supabase schema (10 tables), hardened RLS &amp; RPC migrations, seed
          data, GST helpers, and tests.
        </p>

        <div className="mt-6 space-y-2">
          {routes.map((route) => (
            <div
              key={route.path}
              className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 px-3.5 py-2.5 text-sm"
            >
              <div>
                <p className="font-medium text-stone-800">{route.label}</p>
                <p className="font-mono text-xs text-stone-500">{route.path}</p>
              </div>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                {route.phase}
              </span>
            </div>
          ))}
        </div>

        <p className="mt-6 text-xs text-stone-500">
          Default GST: 5% (CGST 2.5% + SGST 2.5%). Prices in ₹.
        </p>
      </div>
    </main>
  );
}
