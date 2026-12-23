import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { generateQrToken } from '@/lib/tokens';

const uuidSchema = z.string().uuid();

export async function POST(
  _request: Request,
  context: { params: Promise<{ tableId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { tableId } = await context.params;
  if (!uuidSchema.safeParse(tableId).success) {
    return NextResponse.json({ error: 'Invalid table ID.' }, { status: 400 });
  }

  const newToken = generateQrToken(24);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tables')
    .update({ qr_token: newToken })
    .eq('id', tableId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .select('id, label, qr_token')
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
      qrToken: data.qr_token,
      qrUrl: `${getAppUrl()}/t/${data.qr_token}`,
    },
  });
}
