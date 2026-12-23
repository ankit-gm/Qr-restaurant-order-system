import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import { getCurrentStaff, isSupabasePublicEnvConfigured } from '@/lib/auth';
import { getDefaultRouteForRole } from '@/lib/staff-roles';

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

async function LoginContent({ searchParams }: LoginPageProps) {
  const params = await searchParams;

  if (isSupabasePublicEnvConfigured()) {
    const staff = await getCurrentStaff();
    if (staff) {
      redirect(getDefaultRouteForRole(staff.role));
    }
  }

  const envError =
    params.error === 'env_not_configured' || !isSupabasePublicEnvConfigured();

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-widest text-amber-700">
        Spice Route Kitchen
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900">
        Staff Sign In
      </h1>
      <p className="mt-1.5 text-sm text-stone-600">
        Access kitchen, waiter, billing, or admin screens with your staff account.
      </p>

      <LoginForm nextPath={params.next} envError={envError} />

      <div className="mt-6 border-t border-stone-100 pt-4 text-center">
        <Link
          href="/"
          className="text-xs font-medium text-stone-500 hover:text-stone-800"
        >
          ← Back to home
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage(props: LoginPageProps) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Loading sign-in…
          </div>
        }
      >
        <LoginContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
