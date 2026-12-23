import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { cancelOrderSchema } from '@/lib/validation';

export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = await requireStaffApi(['waiter', 'admin']);
  if (!auth.ok) return auth.response;

  const { orderId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = cancelOrderSchema.safeParse({
    orderId,
    reason: typeof body === 'object' && body !== null ? (body as { reason?: unknown }).reason : undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Cancellation reason is required.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('cancel_order', {
    p_order_id: parsed.data.orderId,
    p_reason: parsed.data.reason,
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
