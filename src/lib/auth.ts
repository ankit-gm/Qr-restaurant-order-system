import 'server-only';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { StaffRole } from '@/lib/validation';

export interface AuthenticatedStaff {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  email: string;
  role: StaffRole;
}

export function isSupabasePublicEnvConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * Resolves the currently signed-in Supabase user AND their active staff row.
 * Returns null if unauthenticated, env is unconfigured, or user has no active staff row.
 */
export async function getCurrentStaff(): Promise<AuthenticatedStaff | null> {
  if (!isSupabasePublicEnvConfigured()) return null;

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return null;

  const { data: staffRow, error: staffError } = await supabase
    .from('staff')
    .select('id, user_id, restaurant_id, name, email, role, is_active')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (staffError || !staffRow) return null;

  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('name')
    .eq('id', staffRow.restaurant_id)
    .maybeSingle();

  return {
    id: staffRow.id,
    userId: staffRow.user_id,
    restaurantId: staffRow.restaurant_id,
    restaurantName: restaurant?.name ?? 'Spice Route Kitchen',
    name: staffRow.name,
    email: staffRow.email,
    role: staffRow.role,
  };
}

/**
 * Server Component guard: enforces login + active staff role on protected pages.
 */
export async function requireStaffPage(
  allowedRoles: StaffRole[],
  currentPath: string
): Promise<AuthenticatedStaff> {
  if (!isSupabasePublicEnvConfigured()) {
    redirect(`/login?error=env_not_configured&next=${encodeURIComponent(currentPath)}`);
  }

  const staff = await getCurrentStaff();
  if (!staff) {
    redirect(`/login?next=${encodeURIComponent(currentPath)}`);
  }

  if (!allowedRoles.includes(staff.role)) {
    redirect('/unauthorized');
  }

  return staff;
}

/**
 * API Route Handler guard: enforces login + active staff role on protected endpoints.
 */
export async function requireStaffApi(allowedRoles: StaffRole[]): Promise<
  | { ok: true; staff: AuthenticatedStaff }
  | { ok: false; response: NextResponse }
> {
  if (!isSupabasePublicEnvConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Supabase environment variables are not configured yet.' },
        { status: 503 }
      ),
    };
  }

  const staff = await getCurrentStaff();
  if (!staff) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }

  if (!allowedRoles.includes(staff.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden for your role' }, { status: 403 }),
    };
  }

  return { ok: true, staff };
}
