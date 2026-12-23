import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { isServiceRoleEnvConfigured } from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { STAFF_ROLES } from '@/lib/validation';

const createStaffSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum(STAFF_ROLES),
});

export async function GET() {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('staff')
    .select('id, user_id, name, email, role, is_active, created_at')
    .eq('restaurant_id', auth.staff.restaurantId)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: 'Could not load staff accounts.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    currentStaffId: auth.staff.id,
    staff: (data ?? []).map((member) => ({
      id: member.id,
      userId: member.user_id,
      name: member.name,
      email: member.email,
      role: member.role,
      isActive: member.is_active,
      createdAt: member.created_at,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Server service role key is not configured.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid staff details.' },
      { status: 400 }
    );
  }

  // Server-only admin client creates the Supabase Auth user; key never leaves the server.
  const admin = createSupabaseAdminClient();
  const { data: createdAuth, error: authCreateError } =
    await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
    });

  if (authCreateError || !createdAuth.user) {
    return NextResponse.json(
      { error: authCreateError?.message ?? 'Could not create auth user.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: staffRow, error: staffInsertError } = await supabase
    .from('staff')
    .insert({
      restaurant_id: auth.staff.restaurantId,
      user_id: createdAuth.user.id,
      name: parsed.data.name,
      email: parsed.data.email,
      role: parsed.data.role,
      is_active: true,
    })
    .select('id, user_id, name, email, role, is_active, created_at')
    .single();

  if (staffInsertError || !staffRow) {
    // Roll back the orphaned Auth user so login cannot linger without a staff row.
    await admin.auth.admin.deleteUser(createdAuth.user.id);
    return NextResponse.json(
      { error: staffInsertError?.message ?? 'Could not save staff record.' },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      member: {
        id: staffRow.id,
        userId: staffRow.user_id,
        name: staffRow.name,
        email: staffRow.email,
        role: staffRow.role,
        isActive: staffRow.is_active,
        createdAt: staffRow.created_at,
      },
    },
    { status: 201 }
  );
}
