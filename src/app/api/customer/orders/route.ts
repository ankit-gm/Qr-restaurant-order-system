import { NextResponse } from 'next/server';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { mapRpcError } from '@/lib/supabase/rpc-errors';
import { placeCustomerOrderSchema } from '@/lib/validation';

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = placeCustomerOrderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid order details.' },
      { status: 400 }
    );
  }

  const limit = await checkCustomerRateLimit(request, parsed.data.qrToken, 'order');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured yet. Add Supabase keys to .env.local.' },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();

  // Strictly passes only menuItemId, quantity, and note — never any client price or total.
  const rpcItems = parsed.data.items.map((item) => ({
    menu_item_id: item.menuItemId,
    quantity: item.quantity,
    note: item.note ?? '',
  }));

  const { data, error } = await admin.rpc('place_customer_order', {
    p_qr_token: parsed.data.qrToken,
    p_idempotency_key: parsed.data.idempotencyKey,
    p_customer_note: parsed.data.customerNote ?? '',
    p_items: rpcItems,
  });

  if (error) {
    const mapped = mapRpcError(error.message);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code },
      { status: mapped.status }
    );
  }

  const result = data as {
    order_id: string;
    table_session_id: string;
    order_number: number;
    status: string;
    subtotal_paise: number;
    duplicate: boolean;
  };

  return NextResponse.json(
    {
      orderId: result.order_id,
      tableSessionId: result.table_session_id,
      orderNumber: result.order_number,
      status: result.status,
      subtotalPaise: result.subtotal_paise,
      duplicate: result.duplicate,
    },
    { status: result.duplicate ? 200 : 201 }
  );
}
