import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  targetStatus: z.enum(['cooking', 'ready']),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = await requireStaffApi(['kitchen', 'admin']);
  if (!auth.ok) return auth.response;

  const { orderId } = await context.params;
  if (!uuidSchema.safeParse(orderId).success) {
    return NextResponse.json({ error: 'Invalid order ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Kitchen can only set status to cooking or ready.' },
      { status: 400 }
    );
  }

  // Called via authenticated SSR client so PostgreSQL checks auth.uid(), role, and transition.
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('advance_order_status', {
    p_order_id: orderId,
    p_target_status: parsed.data.targetStatus,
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
