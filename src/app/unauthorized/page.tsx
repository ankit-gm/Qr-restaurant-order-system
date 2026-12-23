import { Suspense } from 'react';
import Link from 'next/link';
import { LogoutButton } from '@/components/auth/LogoutButton';
import { getCurrentStaff } from '@/lib/auth';
import { getDefaultRouteForRole } from '@/lib/staff-roles';

async function UnauthorizedContent() {
  const staff = await getCurrentStaff();
  const homePath = staff ? getDefaultRouteForRole(staff.role) : '/login';

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
        Access Denied
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900">
        Role Not Permitted
      </h1>
      <p className="mt-2 text-sm text-stone-600">
        {staff
          ? `You are signed in as ${staff.name} (${staff.role}), which cannot open this screen.`
          : 'You do not have permission to view this page.'}
      </p>

      <div className="mt-6 flex flex-col gap-2.5">
        <Link
          href={homePath}
          className="rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-800"
        >
          {staff ? `Go to ${staff.role} screen` : 'Go to Sign In'}
        </Link>
        {staff && (
          <LogoutButton className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100" />
        )}
      </div>
    </div>
  );
}

export default function UnauthorizedPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Checking access…
          </div>
        }
      >
        <UnauthorizedContent />
      </Suspense>
    </main>
  );
}
