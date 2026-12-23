import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  gstinSchema,
  gstRateSchema,
  invoicePrefixSchema,
} from '@/lib/validation';

const updateSettingsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  legalName: z.string().trim().max(160).optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  gstin: z.union([gstinSchema, z.literal(''), z.null()]).optional(),
  gstRatePercent: gstRateSchema,
  invoicePrefix: invoicePrefixSchema,
});

export async function GET() {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();
  const [{ data: restaurant, error }, { count: refundAlertsCount }] =
    await Promise.all([
      supabase
        .from('restaurants')
        .select(
          'id, name, slug, currency, gst_rate_percent, gstin, legal_name, address, invoice_prefix, is_active'
        )
        .eq('id', auth.staff.restaurantId)
        .maybeSingle(),
      supabase
        .from('payments')
        .select('id', { count: 'exact', head: true })
        .eq('restaurant_id', auth.staff.restaurantId)
        .eq('needs_refund', true),
    ]);

  if (error || !restaurant) {
    return NextResponse.json(
      { error: 'Could not load restaurant settings.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      currency: restaurant.currency,
      gstRatePercent: Number(restaurant.gst_rate_percent),
      gstin: restaurant.gstin,
      legalName: restaurant.legal_name,
      address: restaurant.address,
      invoicePrefix: restaurant.invoice_prefix,
      isActive: restaurant.is_active,
    },
    refundAlertsCount: refundAlertsCount ?? 0,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid settings.' },
      { status: 400 }
    );
  }

  const normalizedGstin =
    parsed.data.gstin && parsed.data.gstin.length > 0 ? parsed.data.gstin : null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('restaurants')
    .update({
      name: parsed.data.name,
      legal_name: parsed.data.legalName?.trim() || null,
      address: parsed.data.address?.trim() || null,
      gstin: normalizedGstin,
      gst_rate_percent: parsed.data.gstRatePercent,
      invoice_prefix: parsed.data.invoicePrefix,
    })
    .eq('id', auth.staff.restaurantId)
    .select(
      'id, name, slug, currency, gst_rate_percent, gstin, legal_name, address, invoice_prefix, is_active'
    )
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? 'Could not update settings.' },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    restaurant: {
      id: data.id,
      name: data.name,
      slug: data.slug,
      currency: data.currency,
      gstRatePercent: Number(data.gst_rate_percent),
      gstin: data.gstin,
      legalName: data.legal_name,
      address: data.address,
      invoicePrefix: data.invoice_prefix,
      isActive: data.is_active,
    },
  });
}
