import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();

export async function POST(
  _request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = await requireStaffApi(['waiter', 'admin']);
  if (!auth.ok) return auth.response;

  const { orderId } = await context.params;
  if (!uuidSchema.safeParse(orderId).success) {
    return NextResponse.json({ error: 'Invalid order ID.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('advance_order_status', {
    p_order_id: orderId,
    p_target_status: 'served',
  });

  if (error) {
    const mapped = mapRpcError(error.message);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code },
      { status: mapped.status }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
