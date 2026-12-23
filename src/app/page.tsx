import Link from 'next/link';

export default function HomePage() {
  const routes = [
    { label: 'Customer Ordering', path: '/t/[qrToken]', phase: 'Phase 2', href: null },
    { label: 'Staff Login', path: '/login', phase: 'Ready', href: '/login' },
    { label: 'Kitchen Queue', path: '/kitchen', phase: 'Ready', href: '/kitchen' },
    { label: 'Waiter Desk', path: '/waiter', phase: 'Phase 3', href: null },
    { label: 'Billing & GST Invoices', path: '/billing', phase: 'Phase 3', href: null },
    { label: 'Admin & QR Codes', path: '/admin', phase: 'Phase 4', href: null },
    { label: 'Reports & Razorpay', path: '/admin/reports', phase: 'Phase 5', href: null },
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
          Phase 2 complete in code: staff login, role guards, customer ordering
          at <span className="font-mono text-xs">/t/[qrToken]</span>, and the
          protected live kitchen queue. Live Supabase flows remain untested
          until keys are configured (see <span className="font-mono text-xs">TESTING.md</span>).
        </p>

        <div className="mt-6 space-y-2">
          {routes.map((route) => {
            const inner = (
              <>
                <div>
                  <p className="font-medium text-stone-800">{route.label}</p>
                  <p className="font-mono text-xs text-stone-500">{route.path}</p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    route.href
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {route.phase}
                </span>
              </>
            );

            return route.href ? (
              <Link
                key={route.path}
                href={route.href}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm transition hover:border-amber-400 hover:bg-amber-50/40"
              >
                {inner}
              </Link>
            ) : (
              <div
                key={route.path}
                className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 px-3.5 py-2.5 text-sm"
              >
                {inner}
              </div>
            );
          })}
        </div>

        <p className="mt-6 text-xs text-stone-500">
          Default GST: 5% (CGST 2.5% + SGST 2.5%). Prices in ₹.
        </p>
      </div>
    </main>
  );
}
