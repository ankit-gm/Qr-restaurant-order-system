import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { rupeesToPaise } from '@/lib/money';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const createMenuItemSchema = z.object({
  category: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().default(''),
  priceRupees: z.number().finite().min(0).max(100000),
  imageUrl: z.string().url().optional().nullable(),
  isVeg: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});

export async function GET() {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('menu_items')
    .select(
      'id, category, name, description, price_paise, image_url, is_veg, is_available, sort_order'
    )
    .eq('restaurant_id', auth.staff.restaurantId)
    .order('category', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: 'Could not load menu items.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    items: (data ?? []).map((item) => ({
      id: item.id,
      category: item.category,
      name: item.name,
      description: item.description,
      pricePaise: item.price_paise,
      imageUrl: item.image_url,
      isVeg: item.is_veg,
      isAvailable: item.is_available,
      sortOrder: item.sort_order,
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

  const parsed = createMenuItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid menu item.' },
      { status: 400 }
    );
  }

  const pricePaise = rupeesToPaise(parsed.data.priceRupees);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('menu_items')
    .insert({
      restaurant_id: auth.staff.restaurantId,
      category: parsed.data.category,
      name: parsed.data.name,
      description: parsed.data.description,
      price_paise: pricePaise,
      image_url: parsed.data.imageUrl || null,
      is_veg: parsed.data.isVeg,
      is_available: parsed.data.isAvailable,
      sort_order: parsed.data.sortOrder,
    })
    .select(
      'id, category, name, description, price_paise, image_url, is_veg, is_available, sort_order'
    )
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? 'Could not create menu item.' },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      item: {
        id: data.id,
        category: data.category,
        name: data.name,
        description: data.description,
        pricePaise: data.price_paise,
        imageUrl: data.image_url,
        isVeg: data.is_veg,
        isAvailable: data.is_available,
        sortOrder: data.sort_order,
      },
    },
    { status: 201 }
  );
}
