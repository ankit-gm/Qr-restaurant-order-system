import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { rupeesToPaise } from '@/lib/money';
import type { Database } from '@/lib/supabase/database.types';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();
const updateMenuItemSchema = z.object({
  category: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  priceRupees: z.number().finite().min(0).max(100000).optional(),
  imageUrl: z.union([z.string().url(), z.literal(''), z.null()]).optional(),
  isVeg: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { itemId } = await context.params;
  if (!uuidSchema.safeParse(itemId).success) {
    return NextResponse.json({ error: 'Invalid menu item ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateMenuItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid update payload.' },
      { status: 400 }
    );
  }

  const updates: Database['public']['Tables']['menu_items']['Update'] = {};
  if (parsed.data.category !== undefined) updates.category = parsed.data.category;
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.priceRupees !== undefined) {
    updates.price_paise = rupeesToPaise(parsed.data.priceRupees);
  }
  if (parsed.data.imageUrl !== undefined) {
    updates.image_url = parsed.data.imageUrl ? parsed.data.imageUrl : null;
  }
  if (parsed.data.isVeg !== undefined) updates.is_veg = parsed.data.isVeg;
  if (parsed.data.isAvailable !== undefined) updates.is_available = parsed.data.isAvailable;
  if (parsed.data.sortOrder !== undefined) updates.sort_order = parsed.data.sortOrder;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No fields to update.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('menu_items')
    .update(updates)
    .eq('id', itemId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .select(
      'id, category, name, description, price_paise, image_url, is_veg, is_available, sort_order'
    )
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? 'Menu item not found.' },
      { status: error ? 400 : 404 }
    );
  }

  return NextResponse.json({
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
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { itemId } = await context.params;
  if (!uuidSchema.safeParse(itemId).success) {
    return NextResponse.json({ error: 'Invalid menu item ID.' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from('menu_items')
    .delete()
    .eq('id', itemId)
    .eq('restaurant_id', auth.staff.restaurantId);

  if (error) {
    return NextResponse.json(
      {
        error:
          'Cannot delete an item referenced by past orders. Mark it unavailable instead.',
      },
      { status: 409 }
    );
  }

  return NextResponse.json({ ok: true });
}
