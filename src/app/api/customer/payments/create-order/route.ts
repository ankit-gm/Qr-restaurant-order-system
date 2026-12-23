import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import { calculateGstBreakdown } from '@/lib/money';
import {
  createRazorpayTestClient,
  isRazorpayTestConfigured,
} from '@/lib/razorpay';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { qrTokenSchema } from '@/lib/validation';

const bodySchema = z.object({
  qrToken: qrTokenSchema,
});

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid table QR code.' }, { status: 400 });
  }

  const limit = await checkCustomerRateLimit(request, parsed.data.qrToken, 'payment');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured() || !isRazorpayTestConfigured()) {
    return NextResponse.json(
      {
        error:
          'Online test-mode payments are not configured yet. Add Supabase and Razorpay TEST keys (rzp_test_...) to .env.local.',
      },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();

  const { data: table } = await admin
    .from('tables')
    .select('id, label, restaurant_id, is_active')
    .eq('qr_token', parsed.data.qrToken)
    .eq('is_active', true)
    .maybeSingle();

  if (!table) {
    return NextResponse.json(
      { error: 'This table QR code is invalid or inactive.' },
      { status: 404 }
    );
  }

  const { data: session } = await admin
    .from('table_sessions')
    .select('id, restaurant_id, status, gst_rate_percent')
    .eq('table_id', table.id)
    .in('status', ['open', 'billing'])
    .maybeSingle();

  if (!session) {
    return NextResponse.json(
      { error: 'No active bill found for this table.' },
      { status: 404 }
    );
  }

  // Guests can pay online ONLY after billing staff has locked the table.
  if (session.status !== 'billing') {
    return NextResponse.json(
      {
        error:
          'Please ask staff to lock your bill first before paying online.',
        code: 'SESSION_NOT_LOCKED',
      },
      { status: 409 }
    );
  }

  const [{ data: restaurant }, { data: orders }] = await Promise.all([
    admin
      .from('restaurants')
      .select('name, currency')
      .eq('id', session.restaurant_id)
      .maybeSingle(),
    admin
      .from('orders')
      .select('id, status, subtotal_paise')
      .eq('table_session_id', session.id),
  ]);

  const unservedCount = (orders ?? []).filter(
    (o) => o.status !== 'served' && o.status !== 'cancelled'
  ).length;
  if (unservedCount > 0) {
    return NextResponse.json(
      { error: 'All orders must be served or cancelled before payment.' },
      { status: 409 }
    );
  }

  const servedOrders = (orders ?? []).filter((o) => o.status === 'served');
  if (servedOrders.length === 0) {
    return NextResponse.json(
      { error: 'No served orders to pay for.' },
      { status: 409 }
    );
  }

  // Authoritative server-side bill calculation (ignores any client amount).
  const subtotalPaise = servedOrders.reduce((sum, o) => sum + o.subtotal_paise, 0);
  const breakdown = calculateGstBreakdown(
    subtotalPaise,
    Number(session.gst_rate_percent)
  );

  if (breakdown.totalPaise < 100) {
    return NextResponse.json(
      { error: 'Minimum online payment amount is ₹1.00.' },
      { status: 400 }
    );
  }

  let rzpClient: ReturnType<typeof createRazorpayTestClient>;
  try {
    rzpClient = createRazorpayTestClient();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Razorpay test mode error.' },
      { status: 503 }
    );
  }

  const receipt = `tbl_${table.label}_${session.id.slice(0, 8)}`.slice(0, 40);
  const rzpOrder = await rzpClient.client.orders.create({
    amount: breakdown.totalPaise,
    currency: 'INR',
    receipt,
    notes: {
      restaurant_id: session.restaurant_id,
      table_session_id: session.id,
      table_label: table.label,
    },
  });

  const { data: paymentRow, error: insertError } = await admin
    .from('payments')
    .insert({
      restaurant_id: session.restaurant_id,
      table_session_id: session.id,
      method: 'online',
      status: 'pending',
      subtotal_paise: breakdown.subtotalPaise,
      gst_rate_percent: breakdown.gstRatePercent,
      cgst_rate_percent: breakdown.cgstRatePercent,
      sgst_rate_percent: breakdown.sgstRatePercent,
      cgst_paise: breakdown.cgstPaise,
      sgst_paise: breakdown.sgstPaise,
      gst_paise: breakdown.gstPaise,
      total_paise: breakdown.totalPaise,
      razorpay_order_id: rzpOrder.id,
    })
    .select('id')
    .single();

  if (insertError || !paymentRow) {
    return NextResponse.json(
      { error: 'Could not initialize payment record.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      paymentId: paymentRow.id,
      razorpayOrderId: rzpOrder.id,
      amountPaise: breakdown.totalPaise,
      currency: 'INR',
      keyId: rzpClient.keyId,
      restaurantName: restaurant?.name ?? 'Spice Route Kitchen',
      tableLabel: table.label,
      mode: 'test',
    },
    { status: 201 }
  );
}
