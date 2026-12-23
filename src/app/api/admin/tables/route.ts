import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { generateQrToken } from '@/lib/tokens';

const createTableSchema = z.object({
  label: z.string().trim().min(1).max(20),
  capacity: z.number().int().min(1).max(50).default(4),
});

export async function GET() {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tables')
    .select('id, label, capacity, qr_token, is_active, created_at')
    .eq('restaurant_id', auth.staff.restaurantId)
    .order('label', { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: 'Could not load tables.' },
      { status: 500 }
    );
  }

  const appUrl = getAppUrl();
  return NextResponse.json({
    tables: (data ?? []).map((t) => ({
      id: t.id,
      label: t.label,
      capacity: t.capacity,
      qrToken: t.qr_token,
      qrUrl: `${appUrl}/t/${t.qr_token}`,
      isActive: t.is_active,
      createdAt: t.created_at,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = createTableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid table details.' },
      { status: 400 }
    );
  }

  const qrToken = generateQrToken(24);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tables')
    .insert({
      restaurant_id: auth.staff.restaurantId,
      label: parsed.data.label,
      capacity: parsed.data.capacity,
      qr_token: qrToken,
      is_active: true,
    })
    .select('id, label, capacity, qr_token, is_active, created_at')
    .single();

  if (error || !data) {
    return NextResponse.json(
      {
        error: error?.code === '23505'
          ? 'A table with that label already exists.'
          : (error?.message ?? 'Could not create table.'),
      },
      { status: error?.code === '23505' ? 409 : 400 }
    );
  }

  return NextResponse.json(
    {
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
    },
    { status: 201 }
  );
}
