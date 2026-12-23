import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabasePublicEnvConfigured } from '@/lib/auth';
import {
  canAccessRoute,
  getDefaultRouteForRole,
  sanitizeNextPath,
} from '@/lib/staff-roles';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
  next: z.string().optional(),
});

export async function POST(request: Request) {
  if (!isSupabasePublicEnvConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured yet. Add keys to .env.local first.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid login details' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } =
    await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

  if (authError || !authData.user) {
    return NextResponse.json(
      { error: 'Invalid email or password' },
      { status: 401 }
    );
  }

  const { data: staffRow, error: staffError } = await supabase
    .from('staff')
    .select('id, role, name, is_active')
    .eq('user_id', authData.user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (staffError || !staffRow) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'This account is not linked to an active staff profile.' },
      { status: 403 }
    );
  }

  const defaultRoute = getDefaultRouteForRole(staffRow.role);
  const candidate = sanitizeNextPath(parsed.data.next, defaultRoute);
  const redirectTo = canAccessRoute(staffRow.role, candidate)
    ? candidate
    : defaultRoute;

  return NextResponse.json({
    ok: true,
    role: staffRow.role,
    name: staffRow.name,
    redirectTo,
  });
}
