-- Phase 1 Migration 2: Row-Level Security, Privilege Revocations, and RPCs
-- Security model:
--   1. RLS enabled on all 10 tables.
--   2. anon has ZERO table privileges and ZERO function EXECUTE privileges.
--   3. All SECURITY DEFINER functions set search_path = public, pg_temp, revoke
--      EXECUTE from PUBLIC/anon/authenticated, and grant strictly what is needed.
--   4. Staff cannot directly INSERT/UPDATE/DELETE orders, order_items,
--      table_sessions, payments, webhook_events, or invoice_sequences.

-- ============================================================================
-- Enable RLS on every table
-- ============================================================================
alter table public.restaurants enable row level security;
alter table public.staff enable row level security;
alter table public.tables enable row level security;
alter table public.table_sessions enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.invoice_sequences enable row level security;
alter table public.webhook_events enable row level security;

-- ============================================================================
-- Explicit least-privilege table grants
-- ============================================================================
revoke all on table
  public.restaurants,
  public.staff,
  public.tables,
  public.table_sessions,
  public.menu_items,
  public.orders,
  public.order_items,
  public.payments,
  public.invoice_sequences,
  public.webhook_events
from public, anon, authenticated;

-- Authenticated staff read access (still filtered by RLS below)
grant select on table
  public.restaurants,
  public.staff,
  public.tables,
  public.table_sessions,
  public.menu_items,
  public.orders,
  public.order_items,
  public.payments
to authenticated;

-- Admin-managed tables (restricted to admin role via RLS)
grant update on table public.restaurants to authenticated;
grant insert, update, delete on table public.menu_items to authenticated;
grant insert, update, delete on table public.tables to authenticated;
grant insert, update, delete on table public.staff to authenticated;

-- Service role keeps full backend access
grant all on table
  public.restaurants,
  public.staff,
  public.tables,
  public.table_sessions,
  public.menu_items,
  public.orders,
  public.order_items,
  public.payments,
  public.invoice_sequences,
  public.webhook_events
to service_role;

-- ============================================================================
-- Pure SQL helpers (no SECURITY DEFINER needed)
-- ============================================================================
create or replace function public.calculate_gst_breakdown(
  p_subtotal_paise integer,
  p_gst_rate_percent numeric(5,2)
)
returns table (
  cgst_rate_percent numeric(6,3),
  sgst_rate_percent numeric(6,3),
  cgst_paise integer,
  sgst_paise integer,
  gst_paise integer,
  total_paise integer
)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_half_rate numeric(6,3);
  v_component_tax integer;
begin
  if p_subtotal_paise < 0 then
    raise exception 'INVALID_SUBTOTAL: subtotal must be non-negative';
  end if;
  if p_gst_rate_percent < 0 or p_gst_rate_percent > 28 then
    raise exception 'INVALID_GST_RATE: GST rate must be between 0 and 28';
  end if;

  -- Calculate CGST and SGST separately at half rate with identical half-up rounding,
  -- then add them so the two always match and sum to total GST.
  v_half_rate := p_gst_rate_percent / 2.0;
  v_component_tax := round((p_subtotal_paise::numeric * v_half_rate) / 100.0)::integer;

  cgst_rate_percent := v_half_rate;
  sgst_rate_percent := v_half_rate;
  cgst_paise := v_component_tax;
  sgst_paise := v_component_tax;
  gst_paise := v_component_tax + v_component_tax;
  total_paise := p_subtotal_paise + gst_paise;
  return next;
end;
$$;

revoke all on function public.calculate_gst_breakdown(integer, numeric) from public, anon, authenticated;
grant execute on function public.calculate_gst_breakdown(integer, numeric) to authenticated, service_role;

create or replace function public.get_indian_fy_short(p_ts timestamptz default now())
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_local timestamp := p_ts at time zone 'Asia/Kolkata';
  v_year integer := extract(year from v_local)::integer;
  v_month integer := extract(month from v_local)::integer;
  v_start_year integer;
  v_end_year integer;
begin
  if v_month >= 4 then
    v_start_year := v_year;
  else
    v_start_year := v_year - 1;
  end if;
  v_end_year := (v_start_year + 1) % 100;
  return lpad((v_start_year % 100)::text, 2, '0') || '-' || lpad(v_end_year::text, 2, '0');
end;
$$;

revoke all on function public.get_indian_fy_short(timestamptz) from public, anon, authenticated;
grant execute on function public.get_indian_fy_short(timestamptz) to authenticated, service_role;

revoke all on function public.set_updated_at() from public, anon, authenticated;

-- ============================================================================
-- SECURITY DEFINER RLS helpers
-- ============================================================================
create or replace function public.current_staff_restaurant_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.restaurant_id
  from public.staff s
  where s.user_id = auth.uid()
    and s.is_active = true
  limit 1;
$$;

revoke all on function public.current_staff_restaurant_id() from public, anon, authenticated;
grant execute on function public.current_staff_restaurant_id() to authenticated;

create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.role
  from public.staff s
  where s.user_id = auth.uid()
    and s.is_active = true
  limit 1;
$$;

revoke all on function public.current_staff_role() from public, anon, authenticated;
grant execute on function public.current_staff_role() to authenticated;

-- Internal helper: resolve and authorize active caller staff row.
-- Revoked from PUBLIC, anon, authenticated; callable only from SECURITY DEFINER RPCs.
create or replace function public.require_staff(p_allowed_roles text[])
returns public.staff
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHORIZED: authentication required';
  end if;

  select *
  into v_staff
  from public.staff
  where user_id = auth.uid()
    and is_active = true
  limit 1;

  if not found then
    raise exception 'FORBIDDEN: active staff account required';
  end if;

  if not (v_staff.role = any(p_allowed_roles)) then
    raise exception 'FORBIDDEN: role % is not permitted for this action', v_staff.role;
  end if;

  return v_staff;
end;
$$;

revoke all on function public.require_staff(text[]) from public, anon, authenticated;

-- Internal helper: allocate next <= 16-char GST invoice number (PREFIX/YY-YY/NNNNN).
-- Only called inside paid-settlement transactions so failed attempts leave no gaps.
create or replace function public.allocate_invoice_number(
  p_restaurant_id uuid,
  p_ts timestamptz default now()
)
returns table (
  financial_year text,
  invoice_number text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prefix text;
  v_fy text;
  v_next_num integer;
  v_invoice text;
begin
  select r.invoice_prefix
  into v_prefix
  from public.restaurants r
  where r.id = p_restaurant_id;

  if not found then
    raise exception 'RESTAURANT_NOT_FOUND';
  end if;

  if v_prefix !~ '^[A-Z0-9]{1,4}$' then
    raise exception 'INVALID_INVOICE_PREFIX: must be 1 to 4 uppercase alphanumeric chars';
  end if;

  v_fy := public.get_indian_fy_short(p_ts);

  insert into public.invoice_sequences (restaurant_id, financial_year, last_number)
  values (p_restaurant_id, v_fy, 1)
  on conflict (restaurant_id, financial_year)
  do update set last_number = public.invoice_sequences.last_number + 1
  returning last_number into v_next_num;

  if v_next_num > 99999 then
    raise exception 'INVOICE_SEQUENCE_EXHAUSTED: exceeded 99999 for FY %', v_fy;
  end if;

  v_invoice := v_prefix || '/' || v_fy || '/' || lpad(v_next_num::text, 5, '0');

  if char_length(v_invoice) > 16 then
    raise exception 'INVOICE_NUMBER_TOO_LONG: %', v_invoice;
  end if;

  financial_year := v_fy;
  invoice_number := v_invoice;
  return next;
end;
$$;

revoke all on function public.allocate_invoice_number(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.allocate_invoice_number(uuid, timestamptz) to service_role;

-- ============================================================================
-- RLS Policies
-- ============================================================================
-- restaurants
create policy restaurants_staff_select on public.restaurants
  for select to authenticated
  using (id = public.current_staff_restaurant_id());

create policy restaurants_admin_update on public.restaurants
  for update to authenticated
  using (id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin')
  with check (id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

-- staff: each staff reads self; admin manages all staff in restaurant
create policy staff_self_or_admin_select on public.staff
  for select to authenticated
  using (
    user_id = auth.uid()
    or (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin')
  );

create policy staff_admin_insert on public.staff
  for insert to authenticated
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy staff_admin_update on public.staff
  for update to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin')
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy staff_admin_delete on public.staff
  for delete to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

-- tables
create policy tables_staff_select on public.tables
  for select to authenticated
  using (restaurant_id = public.current_staff_restaurant_id());

create policy tables_admin_insert on public.tables
  for insert to authenticated
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy tables_admin_update on public.tables
  for update to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin')
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy tables_admin_delete on public.tables
  for delete to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

-- menu_items
create policy menu_items_staff_select on public.menu_items
  for select to authenticated
  using (restaurant_id = public.current_staff_restaurant_id());

create policy menu_items_admin_insert on public.menu_items
  for insert to authenticated
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy menu_items_admin_update on public.menu_items
  for update to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin')
  with check (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

create policy menu_items_admin_delete on public.menu_items
  for delete to authenticated
  using (restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin');

-- table_sessions, orders, order_items: staff SELECT only; mutations via RPCs only
create policy table_sessions_staff_select on public.table_sessions
  for select to authenticated
  using (restaurant_id = public.current_staff_restaurant_id());

create policy orders_staff_select on public.orders
  for select to authenticated
  using (restaurant_id = public.current_staff_restaurant_id());

create policy order_items_staff_select on public.order_items
  for select to authenticated
  using (restaurant_id = public.current_staff_restaurant_id());

-- payments: only admin and billing can read payment records & refund alerts
create policy payments_billing_admin_select on public.payments
  for select to authenticated
  using (
    restaurant_id = public.current_staff_restaurant_id()
    and public.current_staff_role() in ('admin', 'billing')
  );

-- invoice_sequences and webhook_events: RLS enabled, NO policies for anon/authenticated (service role / definer only)

-- ============================================================================
-- Staff RPCs (granted to authenticated; role & restaurant checked inside)
-- ============================================================================

-- 1. Confirm first order at a table: releases ALL pending_confirmation orders of the session.
create or replace function public.confirm_table_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_session public.table_sessions;
  v_released_count integer;
begin
  v_staff := public.require_staff(array['waiter', 'admin']);

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status <> 'open' then
    raise exception 'INVALID_SESSION_STATUS: cannot confirm session in status %', v_session.status;
  end if;

  if v_session.confirmed_at is null then
    update public.table_sessions
    set confirmed_at = now(),
        confirmed_by = v_staff.id
    where id = v_session.id;
  end if;

  update public.orders
  set status = 'new',
      confirmed_at = coalesce(confirmed_at, now()),
      updated_at = now()
  where table_session_id = v_session.id
    and status = 'pending_confirmation';

  get diagnostics v_released_count = row_count;

  return jsonb_build_object(
    'session_id', v_session.id,
    'released_orders', v_released_count,
    'confirmed_at', now()
  );
end;
$$;

revoke all on function public.confirm_table_session(uuid) from public, anon, authenticated;
grant execute on function public.confirm_table_session(uuid) to authenticated;

-- 2. Reject a fake unconfirmed table visit and close the empty session.
create or replace function public.reject_pending_session(
  p_session_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_session public.table_sessions;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_non_pending_count integer;
  v_cancelled_count integer;
begin
  v_staff := public.require_staff(array['waiter', 'admin']);

  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'INVALID_REASON: rejection reason (3-500 chars) is required';
  end if;

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status <> 'open' or v_session.confirmed_at is not null then
    raise exception 'CANNOT_REJECT: only unconfirmed open sessions can be rejected';
  end if;

  select count(*)
  into v_non_pending_count
  from public.orders
  where table_session_id = v_session.id
    and status not in ('pending_confirmation', 'cancelled');

  if v_non_pending_count > 0 then
    raise exception 'CANNOT_REJECT: session has orders already sent to kitchen';
  end if;

  update public.orders
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = v_reason,
      updated_at = now()
  where table_session_id = v_session.id
    and status = 'pending_confirmation';

  get diagnostics v_cancelled_count = row_count;

  update public.table_sessions
  set status = 'closed',
      close_reason = 'rejected',
      closed_at = now()
  where id = v_session.id;

  return jsonb_build_object(
    'session_id', v_session.id,
    'status', 'closed',
    'close_reason', 'rejected',
    'cancelled_orders', v_cancelled_count
  );
end;
$$;

revoke all on function public.reject_pending_session(uuid, text) from public, anon, authenticated;
grant execute on function public.reject_pending_session(uuid, text) to authenticated;

-- 3. Cancel an individual unserved order (waiter/admin, required reason).
create or replace function public.cancel_order(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_order public.orders;
  v_session public.table_sessions;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  v_staff := public.require_staff(array['waiter', 'admin']);

  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'INVALID_REASON: cancellation reason (3-500 chars) is required';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  select *
  into v_session
  from public.table_sessions
  where id = v_order.table_session_id
  for update;

  if v_session.status <> 'open' then
    raise exception 'SESSION_LOCKED: reopen billing before cancelling orders (session status: %)', v_session.status;
  end if;

  if v_order.status = 'served' then
    raise exception 'CANNOT_CANCEL_SERVED: served orders cannot be cancelled';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'ALREADY_CANCELLED: order is already cancelled';
  end if;

  update public.orders
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = v_reason,
      updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'status', 'cancelled',
    'cancellation_reason', v_reason
  );
end;
$$;

revoke all on function public.cancel_order(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- 4. Advance order status with strict role and state checks.
create or replace function public.advance_order_status(
  p_order_id uuid,
  p_target_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_order public.orders;
begin
  v_staff := public.require_staff(array['kitchen', 'waiter', 'admin']);

  select *
  into v_order
  from public.orders
  where id = p_order_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.status = 'new' and p_target_status = 'cooking' then
    if v_staff.role not in ('kitchen', 'admin') then
      raise exception 'FORBIDDEN: only kitchen or admin can start cooking';
    end if;
    update public.orders
    set status = 'cooking', cooking_at = now(), updated_at = now()
    where id = v_order.id;

  elsif v_order.status = 'cooking' and p_target_status = 'ready' then
    if v_staff.role not in ('kitchen', 'admin') then
      raise exception 'FORBIDDEN: only kitchen or admin can mark ready';
    end if;
    update public.orders
    set status = 'ready', ready_at = now(), updated_at = now()
    where id = v_order.id;

  elsif v_order.status = 'ready' and p_target_status = 'served' then
    if v_staff.role not in ('waiter', 'admin') then
      raise exception 'FORBIDDEN: only waiter or admin can mark served';
    end if;
    update public.orders
    set status = 'served', served_at = now(), updated_at = now()
    where id = v_order.id;

  else
    raise exception 'INVALID_TRANSITION: cannot move order from % to %', v_order.status, p_target_status;
  end if;

  return jsonb_build_object(
    'order_id', v_order.id,
    'previous_status', v_order.status,
    'status', p_target_status
  );
end;
$$;

revoke all on function public.advance_order_status(uuid, text) from public, anon, authenticated;
grant execute on function public.advance_order_status(uuid, text) to authenticated;

-- 5. Start billing: rejects if any non-cancelled order is unserved; locks session to 'billing'.
create or replace function public.start_table_settlement(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_session public.table_sessions;
  v_unserved_count integer;
  v_served_count integer;
  v_subtotal_paise integer;
  v_tax record;
begin
  v_staff := public.require_staff(array['billing', 'admin']);

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status = 'closed' then
    raise exception 'SESSION_CLOSED: table visit is already closed';
  end if;

  select count(*)
  into v_unserved_count
  from public.orders
  where table_session_id = v_session.id
    and status not in ('served', 'cancelled');

  if v_unserved_count > 0 then
    raise exception 'UNSERVED_ORDERS: % order(s) must be served or cancelled before billing', v_unserved_count;
  end if;

  select count(*), coalesce(sum(subtotal_paise), 0)::integer
  into v_served_count, v_subtotal_paise
  from public.orders
  where table_session_id = v_session.id
    and status = 'served';

  if v_served_count = 0 then
    raise exception 'NO_BILLABLE_ORDERS: session has no served orders to bill';
  end if;

  if v_session.status = 'open' then
    update public.table_sessions
    set status = 'billing',
        billing_started_at = now(),
        billing_started_by = v_staff.id
    where id = v_session.id;
  end if;

  select * into v_tax
  from public.calculate_gst_breakdown(v_subtotal_paise, v_session.gst_rate_percent);

  return jsonb_build_object(
    'session_id', v_session.id,
    'status', 'billing',
    'subtotal_paise', v_subtotal_paise,
    'gst_rate_percent', v_session.gst_rate_percent,
    'cgst_rate_percent', v_tax.cgst_rate_percent,
    'sgst_rate_percent', v_tax.sgst_rate_percent,
    'cgst_paise', v_tax.cgst_paise,
    'sgst_paise', v_tax.sgst_paise,
    'gst_paise', v_tax.gst_paise,
    'total_paise', v_tax.total_paise
  );
end;
$$;

revoke all on function public.start_table_settlement(uuid) from public, anon, authenticated;
grant execute on function public.start_table_settlement(uuid) to authenticated;

-- 6. Reopen a locked billing session (marks pending payment attempts as failed).
create or replace function public.reopen_table_session(
  p_session_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_session public.table_sessions;
  v_paid_exists boolean;
  v_failed_count integer;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Session reopened before payment completed');
begin
  v_staff := public.require_staff(array['billing', 'admin']);

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status <> 'billing' then
    raise exception 'NOT_IN_BILLING: only sessions in billing status can be reopened';
  end if;

  select exists (
    select 1 from public.payments
    where table_session_id = v_session.id
      and status = 'paid'
  ) into v_paid_exists;

  if v_paid_exists then
    raise exception 'ALREADY_PAID: cannot reopen a session with a settled payment';
  end if;

  update public.payments
  set status = 'failed',
      failure_reason = v_reason
  where table_session_id = v_session.id
    and status = 'pending';

  get diagnostics v_failed_count = row_count;

  update public.table_sessions
  set status = 'open',
      billing_started_at = null,
      billing_started_by = null
  where id = v_session.id;

  return jsonb_build_object(
    'session_id', v_session.id,
    'status', 'open',
    'failed_pending_payments', v_failed_count
  );
end;
$$;

revoke all on function public.reopen_table_session(uuid, text) from public, anon, authenticated;
grant execute on function public.reopen_table_session(uuid, text) to authenticated;

-- 7. Explicitly mark a pending online payment attempt as failed (e.g. cancelled modal).
create or replace function public.fail_payment_attempt(
  p_payment_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_payment public.payments;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Payment attempt cancelled');
begin
  v_staff := public.require_staff(array['billing', 'admin']);

  select *
  into v_payment
  from public.payments
  where id = p_payment_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if v_payment.status = 'failed' then
    return jsonb_build_object('payment_id', v_payment.id, 'status', 'failed');
  end if;

  if v_payment.status <> 'pending' then
    raise exception 'CANNOT_FAIL_PAYMENT: payment is already %', v_payment.status;
  end if;

  update public.payments
  set status = 'failed',
      failure_reason = v_reason
  where id = v_payment.id;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'status', 'failed',
    'failure_reason', v_reason
  );
end;
$$;

revoke all on function public.fail_payment_attempt(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_payment_attempt(uuid, text) to authenticated;

-- 8. Record cash payment on a locked billing session, issue FY invoice, close session.
create or replace function public.record_cash_payment(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff public.staff;
  v_session public.table_sessions;
  v_restaurant public.restaurants;
  v_unserved_count integer;
  v_served_count integer;
  v_subtotal_paise integer;
  v_tax record;
  v_inv record;
  v_payment public.payments;
  v_now timestamptz := now();
begin
  v_staff := public.require_staff(array['billing', 'admin']);

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = v_staff.restaurant_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status <> 'billing' then
    raise exception 'SESSION_NOT_IN_BILLING: start settlement before collecting cash';
  end if;

  select count(*)
  into v_unserved_count
  from public.orders
  where table_session_id = v_session.id
    and status not in ('served', 'cancelled');

  if v_unserved_count > 0 then
    raise exception 'UNSERVED_ORDERS: all orders must be served or cancelled before payment';
  end if;

  select count(*), coalesce(sum(subtotal_paise), 0)::integer
  into v_served_count, v_subtotal_paise
  from public.orders
  where table_session_id = v_session.id
    and status = 'served';

  if v_served_count = 0 then
    raise exception 'NO_BILLABLE_ORDERS: session has no served orders to bill';
  end if;

  select * into v_restaurant from public.restaurants where id = v_session.restaurant_id;
  select * into v_tax from public.calculate_gst_breakdown(v_subtotal_paise, v_session.gst_rate_percent);
  select * into v_inv from public.allocate_invoice_number(v_session.restaurant_id, v_now);

  -- Mark any leftover pending online payment attempts failed so a late capture
  -- will be flagged refund_required instead of closing or invoicing again.
  update public.payments
  set status = 'failed',
      failure_reason = 'Settled by cash'
  where table_session_id = v_session.id
    and status = 'pending';

  insert into public.payments (
    restaurant_id,
    table_session_id,
    method,
    status,
    financial_year,
    invoice_number,
    restaurant_gstin,
    subtotal_paise,
    gst_rate_percent,
    cgst_rate_percent,
    sgst_rate_percent,
    cgst_paise,
    sgst_paise,
    gst_paise,
    total_paise,
    marked_paid_by,
    paid_at
  )
  values (
    v_session.restaurant_id,
    v_session.id,
    'cash',
    'paid',
    v_inv.financial_year,
    v_inv.invoice_number,
    v_restaurant.gstin,
    v_subtotal_paise,
    v_session.gst_rate_percent,
    v_tax.cgst_rate_percent,
    v_tax.sgst_rate_percent,
    v_tax.cgst_paise,
    v_tax.sgst_paise,
    v_tax.gst_paise,
    v_tax.total_paise,
    v_staff.id,
    v_now
  )
  returning * into v_payment;

  update public.table_sessions
  set status = 'closed',
      close_reason = 'paid',
      closed_at = v_now
  where id = v_session.id;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'session_id', v_session.id,
    'invoice_number', v_payment.invoice_number,
    'financial_year', v_payment.financial_year,
    'subtotal_paise', v_payment.subtotal_paise,
    'cgst_paise', v_payment.cgst_paise,
    'sgst_paise', v_payment.sgst_paise,
    'gst_paise', v_payment.gst_paise,
    'total_paise', v_payment.total_paise,
    'paid_at', v_payment.paid_at
  );
end;
$$;

revoke all on function public.record_cash_payment(uuid) from public, anon, authenticated;
grant execute on function public.record_cash_payment(uuid) to authenticated;

-- ============================================================================
-- Server-only RPCs (granted to service_role ONLY)
-- ============================================================================

-- 9. Place a customer order with server-computed prices, idempotency, and billing lock.
create or replace function public.place_customer_order(
  p_qr_token text,
  p_idempotency_key text,
  p_customer_note text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_table public.tables;
  v_restaurant public.restaurants;
  v_session public.table_sessions;
  v_existing_order public.orders;
  v_order public.orders;
  v_order_status text;
  v_next_order_num integer;
  v_subtotal_paise integer := 0;
  v_item jsonb;
  v_menu_item public.menu_items;
  v_qty integer;
  v_note text;
  v_line_total integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART: at least one menu item is required';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'TOO_MANY_ITEMS: maximum 50 items per order';
  end if;

  -- Lock table row first to serialize concurrent double-taps and session creation.
  select *
  into v_table
  from public.tables
  where qr_token = p_qr_token
    and is_active = true
  for update;

  if not found then
    raise exception 'INVALID_QR_TOKEN';
  end if;

  select *
  into v_restaurant
  from public.restaurants
  where id = v_table.restaurant_id
    and is_active = true;

  if not found then
    raise exception 'RESTAURANT_INACTIVE';
  end if;

  -- Idempotency check: return existing order on double-tap/retry.
  select *
  into v_existing_order
  from public.orders
  where table_id = v_table.id
    and idempotency_key = p_idempotency_key
  limit 1;

  if found then
    return jsonb_build_object(
      'order_id', v_existing_order.id,
      'table_session_id', v_existing_order.table_session_id,
      'order_number', v_existing_order.order_number,
      'status', v_existing_order.status,
      'subtotal_paise', v_existing_order.subtotal_paise,
      'duplicate', true
    );
  end if;

  -- Find active session or create a new one.
  select *
  into v_session
  from public.table_sessions
  where table_id = v_table.id
    and status in ('open', 'billing')
  for update;

  if found then
    if v_session.status = 'billing' then
      raise exception 'BILLING_IN_PROGRESS: billing has started for this table; please ask staff to reopen if you want to order more';
    end if;
  else
    insert into public.table_sessions (
      restaurant_id,
      table_id,
      status,
      gst_rate_percent
    )
    values (
      v_restaurant.id,
      v_table.id,
      'open',
      v_restaurant.gst_rate_percent
    )
    returning * into v_session;
  end if;

  -- First order (and any order placed before waiter confirms the session) waits for confirmation.
  if v_session.confirmed_at is null then
    v_order_status := 'pending_confirmation';
  else
    v_order_status := 'new';
  end if;

  select coalesce(max(order_number), 0) + 1
  into v_next_order_num
  from public.orders
  where table_session_id = v_session.id;

  -- Insert order shell first, compute authoritative subtotal from menu_items.
  insert into public.orders (
    restaurant_id,
    table_session_id,
    table_id,
    order_number,
    idempotency_key,
    status,
    customer_note,
    subtotal_paise
  )
  values (
    v_restaurant.id,
    v_session.id,
    v_table.id,
    v_next_order_num,
    p_idempotency_key,
    v_order_status,
    nullif(btrim(coalesce(p_customer_note, '')), ''),
    0
  )
  returning * into v_order;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 50 then
      raise exception 'INVALID_QUANTITY';
    end if;

    select *
    into v_menu_item
    from public.menu_items
    where id = (v_item ->> 'menu_item_id')::uuid
      and restaurant_id = v_restaurant.id;

    if not found then
      raise exception 'MENU_ITEM_NOT_FOUND';
    end if;

    if not v_menu_item.is_available then
      raise exception 'ITEM_UNAVAILABLE: % is currently unavailable', v_menu_item.name;
    end if;

    v_note := nullif(btrim(coalesce(v_item ->> 'note', '')), '');
    v_line_total := v_menu_item.price_paise * v_qty;
    v_subtotal_paise := v_subtotal_paise + v_line_total;

    insert into public.order_items (
      restaurant_id,
      order_id,
      menu_item_id,
      item_name,
      unit_price_paise,
      quantity,
      note,
      line_total_paise
    )
    values (
      v_restaurant.id,
      v_order.id,
      v_menu_item.id,
      v_menu_item.name,
      v_menu_item.price_paise,
      v_qty,
      v_note,
      v_line_total
    );
  end loop;

  update public.orders
  set subtotal_paise = v_subtotal_paise
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'order_id', v_order.id,
    'table_session_id', v_order.table_session_id,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'subtotal_paise', v_order.subtotal_paise,
    'duplicate', false
  );
end;
$$;

revoke all on function public.place_customer_order(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.place_customer_order(text, text, text, jsonb) to service_role;

-- 10. Complete Razorpay payment (webhook/server-only).
-- Verifies order ID, currency ('INR'), and exact amount_paise.
-- Late captures (session reopened, already paid, or failed attempt) are NEVER
-- used to close the session or issue a second invoice; they are flagged refund_required.
create or replace function public.complete_razorpay_payment(
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_amount_paise integer,
  p_currency text,
  p_paid_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments;
  v_session public.table_sessions;
  v_restaurant public.restaurants;
  v_other_paid_exists boolean;
  v_inv record;
  v_effective_paid_at timestamptz := coalesce(p_paid_at, now());
  v_refund_reason text;
begin
  select *
  into v_payment
  from public.payments
  where razorpay_order_id = p_razorpay_order_id
    and method = 'online'
  for update;

  if not found then
    raise exception 'PAYMENT_ORDER_NOT_FOUND: %', p_razorpay_order_id;
  end if;

  if upper(coalesce(p_currency, '')) <> 'INR' then
    raise exception 'CURRENCY_MISMATCH: expected INR, got %', p_currency;
  end if;

  if p_amount_paise <> v_payment.total_paise then
    raise exception 'AMOUNT_MISMATCH: expected % paise, got % paise', v_payment.total_paise, p_amount_paise;
  end if;

  -- Idempotent repeat delivery checks
  if v_payment.status = 'paid' then
    return jsonb_build_object(
      'outcome', 'already_paid',
      'payment_id', v_payment.id,
      'invoice_number', v_payment.invoice_number
    );
  end if;

  if v_payment.status = 'refund_required' then
    return jsonb_build_object(
      'outcome', 'already_flagged_refund',
      'payment_id', v_payment.id,
      'refund_reason', v_payment.refund_reason
    );
  end if;

  if v_payment.status = 'refunded' then
    return jsonb_build_object(
      'outcome', 'already_refunded',
      'payment_id', v_payment.id
    );
  end if;

  select *
  into v_session
  from public.table_sessions
  where id = v_payment.table_session_id
  for update;

  select exists (
    select 1 from public.payments
    where table_session_id = v_session.id
      and status = 'paid'
      and id <> v_payment.id
  ) into v_other_paid_exists;

  -- Late payment check: reopened session, already paid (e.g. cash), closed, or cancelled attempt.
  if v_other_paid_exists or v_session.status <> 'billing' or v_payment.status = 'failed' then
    if v_other_paid_exists then
      v_refund_reason := 'Late online capture after session was already paid';
    elsif v_session.status = 'open' then
      v_refund_reason := 'Late online capture after session was reopened';
    elsif v_session.status = 'closed' then
      v_refund_reason := 'Late online capture after session was closed';
    else
      v_refund_reason := 'Late online capture on a cancelled/failed payment attempt';
    end if;

    update public.payments
    set status = 'refund_required',
        needs_refund = true,
        refund_reason = v_refund_reason,
        razorpay_payment_id = p_razorpay_payment_id,
        paid_at = v_effective_paid_at,
        flagged_at = now()
    where id = v_payment.id;

    return jsonb_build_object(
      'outcome', 'refund_required',
      'payment_id', v_payment.id,
      'session_id', v_session.id,
      'refund_reason', v_refund_reason
    );
  end if;

  select * into v_restaurant from public.restaurants where id = v_session.restaurant_id;
  select * into v_inv from public.allocate_invoice_number(v_session.restaurant_id, v_effective_paid_at);

  update public.payments
  set status = 'paid',
      financial_year = v_inv.financial_year,
      invoice_number = v_inv.invoice_number,
      restaurant_gstin = v_restaurant.gstin,
      razorpay_payment_id = p_razorpay_payment_id,
      paid_at = v_effective_paid_at
  where id = v_payment.id;

  update public.table_sessions
  set status = 'closed',
      close_reason = 'paid',
      closed_at = v_effective_paid_at
  where id = v_session.id;

  return jsonb_build_object(
    'outcome', 'paid',
    'payment_id', v_payment.id,
    'session_id', v_session.id,
    'invoice_number', v_inv.invoice_number,
    'financial_year', v_inv.financial_year
  );
end;
$$;

revoke all on function public.complete_razorpay_payment(text, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.complete_razorpay_payment(text, text, integer, text, timestamptz) to service_role;

-- Optional: Enable Supabase Realtime on orders and table_sessions for authenticated staff UI.
-- RLS strictly blocks anon clients from receiving these changes.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.orders;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.table_sessions;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
