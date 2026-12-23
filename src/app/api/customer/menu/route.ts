import { NextResponse } from 'next/server';
import {
  checkCustomerRateLimit,
  isServiceRoleEnvConfigured,
  rateLimitExceededResponse,
} from '@/lib/customer-rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { qrTokenSchema } from '@/lib/validation';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tokenParsed = qrTokenSchema.safeParse(searchParams.get('token') ?? '');

  if (!tokenParsed.success) {
    return NextResponse.json(
      { error: 'Invalid table QR code.' },
      { status: 400 }
    );
  }

  const limit = await checkCustomerRateLimit(request, tokenParsed.data, 'menu');
  if (!limit.allowed) return rateLimitExceededResponse(limit);

  if (!isServiceRoleEnvConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured yet. Add Supabase keys to .env.local.' },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();

  const { data: table, error: tableError } = await admin
    .from('tables')
    .select('id, label, restaurant_id, is_active')
    .eq('qr_token', tokenParsed.data)
    .eq('is_active', true)
    .maybeSingle();

  if (tableError || !table) {
    return NextResponse.json(
      { error: 'This table QR code is invalid or inactive.' },
      { status: 404 }
    );
  }

  const { data: restaurant, error: restaurantError } = await admin
    .from('restaurants')
    .select('id, name, currency, gst_rate_percent, is_active')
    .eq('id', table.restaurant_id)
    .eq('is_active', true)
    .maybeSingle();

  if (restaurantError || !restaurant) {
    return NextResponse.json(
      { error: 'This restaurant is currently unavailable.' },
      { status: 403 }
    );
  }

  const [{ data: menuItems, error: menuError }, { data: activeSession }] =
    await Promise.all([
      admin
        .from('menu_items')
        .select(
          'id, category, name, description, price_paise, image_url, is_veg, is_available, sort_order'
        )
        .eq('restaurant_id', restaurant.id)
        .eq('is_available', true)
        .order('category', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true }),
      admin
        .from('table_sessions')
        .select('id, status, gst_rate_percent, confirmed_at')
        .eq('table_id', table.id)
        .in('status', ['open', 'billing'])
        .maybeSingle(),
    ]);

  if (menuError) {
    return NextResponse.json(
      { error: 'Could not load menu right now.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    restaurant: {
      name: restaurant.name,
      currency: restaurant.currency,
      gstRatePercent: Number(
        activeSession?.gst_rate_percent ?? restaurant.gst_rate_percent
      ),
    },
    table: {
      label: table.label,
    },
    session: activeSession
      ? {
          id: activeSession.id,
          status: activeSession.status,
          confirmed: Boolean(activeSession.confirmed_at),
        }
      : null,
    menuItems: (menuItems ?? []).map((item) => ({
      id: item.id,
      category: item.category,
      name: item.name,
      description: item.description,
      pricePaise: item.price_paise,
      imageUrl: item.image_url,
      isVeg: item.is_veg,
    })),
  });
}
