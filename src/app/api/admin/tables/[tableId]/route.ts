import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import type { Database } from '@/lib/supabase/database.types';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();
const updateTableSchema = z.object({
  label: z.string().trim().min(1).max(20).optional(),
  capacity: z.number().int().min(1).max(50).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tableId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { tableId } = await context.params;
  if (!uuidSchema.safeParse(tableId).success) {
    return NextResponse.json({ error: 'Invalid table ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateTableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid table update.' },
      { status: 400 }
    );
  }

  const updates: Database['public']['Tables']['tables']['Update'] = {};
  if (parsed.data.label !== undefined) updates.label = parsed.data.label;
  if (parsed.data.capacity !== undefined) updates.capacity = parsed.data.capacity;
  if (parsed.data.isActive !== undefined) updates.is_active = parsed.data.isActive;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No fields to update.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tables')
    .update(updates)
    .eq('id', tableId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .select('id, label, capacity, qr_token, is_active, created_at')
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? 'Table not found.' },
      { status: error ? 400 : 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    table: {
      id: data.id,
      label: data.label,
      capacity: data.capacity,
      qrToken: data.qr_token,
      qrUrl: `${getAppUrl()}/t/${data.qr_token}`,
      isActive: data.is_active,
      createdAt: data.created_at,
    },
  });
}
