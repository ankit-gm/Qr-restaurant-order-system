-- Phase 1 Migration 1: Core Schema (10 tables)
-- All monetary values are stored in integer paise (100 paise = ₹1).
-- Uses built-in gen_random_uuid() (PostgreSQL 13+) to avoid pgcrypto schema issues on Supabase.

-- Helper trigger function for updated_at columns
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 1. Restaurants
create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  currency text not null default 'INR' check (currency = 'INR'),
  gst_rate_percent numeric(5,2) not null default 5.00
    check (gst_rate_percent >= 0 and gst_rate_percent <= 28),
  gstin text null
    check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  legal_name text null check (legal_name is null or char_length(btrim(legal_name)) between 1 and 160),
  address text null check (address is null or char_length(btrim(address)) <= 500),
  -- Max 4 chars so PREFIX/YY-YY/NNNNN is at most 16 characters (4 + 1 + 5 + 1 + 5 = 16).
  invoice_prefix text not null default 'INV'
    check (invoice_prefix ~ '^[A-Z0-9]{1,4}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_restaurants_updated_at
  before update on public.restaurants
  for each row execute function public.set_updated_at();

-- 2. Staff (linked 1:1 to auth.users)
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  email text not null check (char_length(btrim(email)) between 3 and 254),
  role text not null check (role in ('admin', 'kitchen', 'waiter', 'billing')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index idx_staff_restaurant_role on public.staff (restaurant_id, role) where is_active;

-- 3. Dining Tables
create table public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 20),
  capacity integer not null default 4 check (capacity between 1 and 50),
  -- Cryptographically random token (64 hex chars, 244 bits CSPRNG entropy via built-in gen_random_uuid()).
  -- Never derived from table label/ID and free of pgcrypto search_path issues.
  qr_token text not null unique
    default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    check (qr_token ~ '^[A-Za-z0-9_-]{24,64}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, label)
);

create index idx_tables_restaurant on public.tables (restaurant_id);

-- 4. Table Sessions (one open/billing visit per table at a time)
create table public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'billing', 'closed')),
  gst_rate_percent numeric(5,2) not null check (gst_rate_percent >= 0 and gst_rate_percent <= 28),
  confirmed_at timestamptz null,
  confirmed_by uuid null references public.staff(id) on delete set null,
  billing_started_at timestamptz null,
  billing_started_by uuid null references public.staff(id) on delete set null,
  close_reason text null check (close_reason is null or close_reason in ('paid', 'rejected')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz null,
  check (
    (status = 'closed' and closed_at is not null and close_reason is not null)
    or (status in ('open', 'billing') and closed_at is null and close_reason is null)
  )
);

-- Guarantees at most one active (open or billing) session per table.
create unique index one_active_session_per_table
  on public.table_sessions (table_id)
  where status in ('open', 'billing');

create index idx_table_sessions_restaurant_status
  on public.table_sessions (restaurant_id, status, opened_at desc);

-- 5. Menu Items
create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 1 and 60),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  price_paise integer not null check (price_paise >= 0),
  image_url text null,
  is_veg boolean not null default true,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_menu_items_restaurant_cat
  on public.menu_items (restaurant_id, category, sort_order, name);

create trigger trg_menu_items_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

-- 6. Orders
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_session_id uuid not null references public.table_sessions(id) on delete restrict,
  table_id uuid not null references public.tables(id) on delete restrict,
  order_number integer not null check (order_number > 0),
  idempotency_key text not null
    check (char_length(idempotency_key) between 8 and 128 and idempotency_key ~ '^[A-Za-z0-9._:-]+$'),
  status text not null check (
    status in ('pending_confirmation', 'new', 'cooking', 'ready', 'served', 'cancelled')
  ),
  customer_note text null check (customer_note is null or char_length(customer_note) <= 500),
  subtotal_paise integer not null check (subtotal_paise >= 0),
  confirmed_at timestamptz null,
  cooking_at timestamptz null,
  ready_at timestamptz null,
  served_at timestamptz null,
  cancelled_at timestamptz null,
  cancellation_reason text null check (
    cancellation_reason is null or char_length(btrim(cancellation_reason)) between 1 and 500
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Prevents double-tap duplicate orders even if the table session is newly opened.
  unique (table_id, idempotency_key),
  unique (table_session_id, order_number),
  check (status <> 'cancelled' or (cancelled_at is not null and cancellation_reason is not null))
);

create index idx_orders_restaurant_status_created
  on public.orders (restaurant_id, status, created_at asc);

create index idx_orders_session on public.orders (table_session_id, created_at asc);

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- 7. Order Items (immutable price/name snapshot)
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete restrict,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 120),
  unit_price_paise integer not null check (unit_price_paise >= 0),
  quantity integer not null check (quantity between 1 and 50),
  note text null check (note is null or char_length(note) <= 250),
  line_total_paise integer not null,
  created_at timestamptz not null default now(),
  check (line_total_paise = unit_price_paise * quantity)
);

create index idx_order_items_order on public.order_items (order_id);

-- 8. Invoice Sequences (per restaurant & Indian financial year, 5-digit max)
create table public.invoice_sequences (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  financial_year text not null check (financial_year ~ '^[0-9]{2}-[0-9]{2}$'),
  last_number integer not null default 0 check (last_number between 0 and 99999),
  primary key (restaurant_id, financial_year)
);

-- 9. Payments & GST Invoices
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_session_id uuid not null references public.table_sessions(id) on delete restrict,
  method text not null check (method in ('cash', 'online')),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refund_required', 'refunded')),
  financial_year text null check (financial_year is null or financial_year ~ '^[0-9]{2}-[0-9]{2}$'),
  -- Indian GST rule: invoice serial number must not exceed 16 characters.
  invoice_number text null check (invoice_number is null or char_length(invoice_number) <= 16),
  restaurant_gstin text null,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  gst_rate_percent numeric(5,2) not null check (gst_rate_percent between 0 and 28),
  cgst_rate_percent numeric(6,3) not null check (cgst_rate_percent = gst_rate_percent / 2.0),
  sgst_rate_percent numeric(6,3) not null check (sgst_rate_percent = gst_rate_percent / 2.0),
  cgst_paise integer not null check (cgst_paise >= 0),
  sgst_paise integer not null check (sgst_paise >= 0),
  gst_paise integer not null check (gst_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  razorpay_order_id text null unique,
  razorpay_payment_id text null unique,
  needs_refund boolean not null default false,
  refund_reason text null check (refund_reason is null or char_length(btrim(refund_reason)) between 1 and 500),
  failure_reason text null check (failure_reason is null or char_length(btrim(failure_reason)) between 1 and 500),
  marked_paid_by uuid null references public.staff(id) on delete set null,
  paid_at timestamptz null,
  flagged_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (restaurant_id, invoice_number),
  -- CGST and SGST are calculated separately with the same rounding and summed into GST.
  check (
    cgst_paise = sgst_paise
    and gst_paise = cgst_paise + sgst_paise
    and total_paise = subtotal_paise + gst_paise
  ),
  -- Invoices are assigned only on paid payments (never on pending/failed/refund_required).
  check (
    (status = 'paid' and invoice_number is not null and financial_year is not null and paid_at is not null)
    or (status in ('pending', 'failed', 'refund_required') and invoice_number is null and financial_year is null)
    or (status = 'refunded')
  ),
  check (
    status <> 'refund_required'
    or (needs_refund = true and refund_reason is not null and flagged_at is not null)
  )
);

-- Guarantees at most one settled invoice/paid payment per table session.
create unique index one_paid_payment_per_session
  on public.payments (table_session_id)
  where status = 'paid';

create index idx_payments_restaurant_created on public.payments (restaurant_id, created_at desc);
create index idx_payments_refund_alerts
  on public.payments (restaurant_id, flagged_at desc)
  where needs_refund = true;

-- 10. Webhook Events (idempotent delivery log, service-role only)
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  event_id text not null unique check (char_length(btrim(event_id)) between 1 and 200),
  event_type text not null check (char_length(btrim(event_type)) between 1 and 120),
  signature_verified boolean not null,
  payload jsonb not null,
  status text not null default 'received'
    check (status in ('received', 'processed', 'ignored', 'failed')),
  error_message text null,
  received_at timestamptz not null default now(),
  processed_at timestamptz null
);

create index idx_webhook_events_status on public.webhook_events (status, received_at desc);
