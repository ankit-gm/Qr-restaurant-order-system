import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { isServiceRoleEnvConfigured } from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { STAFF_ROLES } from '@/lib/validation';

const uuidSchema = z.string().uuid();
const updateStaffSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(STAFF_ROLES).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ staffId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { staffId } = await context.params;
  if (!uuidSchema.safeParse(staffId).success) {
    return NextResponse.json({ error: 'Invalid staff ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid update payload.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: target, error: targetError } = await supabase
    .from('staff')
    .select('id, user_id, role, is_active, restaurant_id')
    .eq('id', staffId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .maybeSingle();

  if (targetError || !target) {
    return NextResponse.json({ error: 'Staff account not found.' }, { status: 404 });
  }

  const nextRole = parsed.data.role ?? target.role;
  const nextActive = parsed.data.isActive ?? target.is_active;

  // App-level guard (DB trigger trg_protect_last_active_admin also enforces this atomically).
  if (
    target.role === 'admin' &&
    target.is_active &&
    (nextRole !== 'admin' || !nextActive)
  ) {
    const { count: otherActiveAdmins } = await supabase
      .from('staff')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', auth.staff.restaurantId)
      .eq('role', 'admin')
      .eq('is_active', true)
      .neq('id', target.id);

    if ((otherActiveAdmins ?? 0) === 0) {
      return NextResponse.json(
        { error: 'Cannot deactivate or demote the last active admin.' },
        { status: 409 }
      );
    }
  }

  const updates: Database['public']['Tables']['staff']['Update'] = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.role !== undefined) updates.role = parsed.data.role;
  if (parsed.data.isActive !== undefined) updates.is_active = parsed.data.isActive;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No fields to update.' }, { status: 400 });
  }

  const { data: updated, error: updateError } = await supabase
    .from('staff')
    .update(updates)
    .eq('id', target.id)
    .eq('restaurant_id', auth.staff.restaurantId)
    .select('id, user_id, name, email, role, is_active, created_at')
    .single();

  if (updateError || !updated) {
    const mapped = mapRpcError(updateError?.message);
    return NextResponse.json(
      { error: mapped.code === 'LAST_ADMIN_PROTECTED' ? mapped.message : (updateError?.message ?? 'Could not update staff account.') },
      { status: mapped.code === 'LAST_ADMIN_PROTECTED' ? 409 : 400 }
    );
  }

  // Immediately ban/unban Auth user server-side so deactivated staff lose token refresh too.
  if (
    parsed.data.isActive !== undefined &&
    parsed.data.isActive !== target.is_active &&
    isServiceRoleEnvConfigured()
  ) {
    const admin = createSupabaseAdminClient();
    await admin.auth.admin.updateUserById(target.user_id, {
      ban_duration: parsed.data.isActive ? 'none' : '876000h',
    });
  }

  return NextResponse.json({
    ok: true,
    member: {
      id: updated.id,
      userId: updated.user_id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      isActive: updated.is_active,
      createdAt: updated.created_at,
    },
  });
}
