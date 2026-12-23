-- Seed Data: Spice Route Kitchen (5% GST, ₹ prices stored in integer paise)
-- Run AFTER migrations 202612230001..202612230003.

insert into public.restaurants (
  id,
  name,
  slug,
  currency,
  gst_rate_percent,
  gstin,
  legal_name,
  address,
  invoice_prefix,
  is_active
)
values (
  '11111111-1111-4111-8111-111111111111',
  'Spice Route Kitchen',
  'spice-route-kitchen',
  'INR',
  5.00,
  null, -- Set your real 15-character GSTIN in Admin settings when ready
  'Spice Route Kitchen',
  '12 MG Road, Indiranagar, Bengaluru, Karnataka 560038',
  'SRK',
  true
)
on conflict (slug) do nothing;

-- 6 tables with cryptographically random QR tokens (never the table label)
insert into public.tables (restaurant_id, label, capacity, qr_token)
values
  ('11111111-1111-4111-8111-111111111111', 'T1', 2, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('11111111-1111-4111-8111-111111111111', 'T2', 4, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('11111111-1111-4111-8111-111111111111', 'T3', 4, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('11111111-1111-4111-8111-111111111111', 'T4', 6, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('11111111-1111-4111-8111-111111111111', 'T5', 2, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('11111111-1111-4111-8111-111111111111', 'T6', 8, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (restaurant_id, label) do nothing;

-- Menu items (prices in paise: 24900 = ₹249.00)
insert into public.menu_items (restaurant_id, category, name, description, price_paise, is_veg, sort_order)
values
  -- Starters
  ('11111111-1111-4111-8111-111111111111', 'Starters', 'Paneer Tikka', 'Char-grilled cottage cheese marinated in spiced yogurt with mint chutney.', 27900, true, 1),
  ('11111111-1111-4111-8111-111111111111', 'Starters', 'Crispy Corn Pepper', 'Golden sweet corn tossed with crushed black pepper, curry leaves, and lime.', 21900, true, 2),
  ('11111111-1111-4111-8111-111111111111', 'Starters', 'Chicken 65', 'Classic South Indian spiced fried chicken bites with green chillies.', 29900, false, 3),
  ('11111111-1111-4111-8111-111111111111', 'Starters', 'Hara Bhara Kebab', 'Spinach, green pea, and potato patties seared crisp on the griddle.', 23900, true, 4),

  -- Mains
  ('11111111-1111-4111-8111-111111111111', 'Mains', 'Butter Chicken', 'Tandoori chicken simmered in a velvety tomato-cashew butter gravy.', 36900, false, 1),
  ('11111111-1111-4111-8111-111111111111', 'Mains', 'Dal Makhani', 'Slow-simmered black lentils finished with butter and fresh cream.', 26900, true, 2),
  ('11111111-1111-4111-8111-111111111111', 'Mains', 'Kadai Paneer', 'Cottage cheese and bell peppers cooked with freshly pounded kadai masala.', 31900, true, 3),
  ('11111111-1111-4111-8111-111111111111', 'Mains', 'Malabar Chicken Curry', 'Coastal Kerala coconut curry tempered with mustard seeds and curry leaves.', 35900, false, 4),

  -- Breads & Rice
  ('11111111-1111-4111-8111-111111111111', 'Breads & Rice', 'Garlic Butter Naan', 'Tandoor-baked leavened flatbread brushed with garlic butter.', 7900, true, 1),
  ('11111111-1111-4111-8111-111111111111', 'Breads & Rice', 'Tandoori Roti', 'Whole wheat flatbread baked crisp in the clay oven.', 4900, true, 2),
  ('11111111-1111-4111-8111-111111111111', 'Breads & Rice', 'Hyderabadi Veg Biryani', 'Fragrant basmati rice layered with spiced vegetables, saffron, and mint.', 28900, true, 3),
  ('11111111-1111-4111-8111-111111111111', 'Breads & Rice', 'Chicken Dum Biryani', 'Slow-cooked aromatic basmati rice with tender marinated chicken and raita.', 34900, false, 4),

  -- Beverages & Desserts
  ('11111111-1111-4111-8111-111111111111', 'Beverages', 'Masala Chai', 'Assam tea brewed with ginger, cardamom, and whole milk.', 6900, true, 1),
  ('11111111-1111-4111-8111-111111111111', 'Beverages', 'Fresh Lime Soda', 'Chilled lime sparkling drink — sweet, salted, or mixed.', 8900, true, 2),
  ('11111111-1111-4111-8111-111111111111', 'Beverages', 'Mango Lassi', 'Thick yogurt smoothie blended with Alphonso mango pulp.', 12900, true, 3),
  ('11111111-1111-4111-8111-111111111111', 'Desserts', 'Gulab Jamun (2 pcs)', 'Warm khoya dumplings soaked in saffron-cardamom syrup.', 11900, true, 1);

-- After creating your first Auth user in Supabase Dashboard (Authentication -> Users),
-- link it as admin like this (replace the UUID and email):
--
-- insert into public.staff (restaurant_id, user_id, name, email, role)
-- values (
--   '11111111-1111-4111-8111-111111111111',
--   '<AUTH_USER_UUID>',
--   'Owner Admin',
--   'admin@spiceroutekitchen.example',
--   'admin'
-- );
