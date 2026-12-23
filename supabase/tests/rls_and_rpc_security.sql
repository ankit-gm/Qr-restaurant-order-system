-- Comprehensive RLS, RPC, Multi-Tenant, Billing-Lock, Cancel & Late-Payment Verification
-- Runs inside BEGIN ... ROLLBACK so ZERO test data is left behind.
-- Fails loudly (RAISE EXCEPTION) if ANY assertion fails. Never swallows FAIL errors.
--
-- How to run:
--   Paste the entire file into Supabase Dashboard -> SQL Editor and click Run.
--   - PASS: completes with no errors (all assertions + RAISE NOTICE checks passed).
--   - FAIL: aborts immediately with a red ERROR describing the exact failed check.
--   - Cleanup: ends with ROLLBACK, leaving zero rows in any table (including auth.users
--     and invoice_sequences).
--
-- NOTE: Requires migrations 202612230001, 202612230002, and 202612230003 applied first.

begin;

-- ============================================================================
-- 1. Verify RLS is enabled on ALL 10 public tables
-- ============================================================================
do $$
declare
  v_missing text[];
begin
  select array_agg(t.tablename order by t.tablename)
  into v_missing
  from pg_tables t
  join pg_class c on c.relname = t.tablename
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = t.schemaname
  where t.schemaname = 'public'
    and t.tablename in (
      'restaurants', 'staff', 'tables', 'table_sessions', 'menu_items',
      'orders', 'order_items', 'payments', 'invoice_sequences', 'webhook_events'
    )
    and c.relrowsecurity = false;

  if v_missing is not null then
    raise exception 'FAIL: RLS missing on tables: %', v_missing;
  end if;
  raise notice 'PASS [1]: RLS enabled on all 10 tables';
end $$;

-- ============================================================================
-- 2. Verify EVERY SECURITY DEFINER function has fixed search_path & denies anon/public
-- ============================================================================
do $$
declare
  v_rec record;
begin
  for v_rec in
    select
      p.oid,
      p.proname,
      pg_get_function_identity_arguments(p.oid) as args,
      p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef = true
  loop
    if v_rec.proconfig is null or not exists (
      select 1 from unnest(v_rec.proconfig) cfg
      where cfg like 'search_path=%'
    ) then
      raise exception 'FAIL: SECURITY DEFINER function public.%(%) lacks fixed search_path',
        v_rec.proname, v_rec.args;
    end if;

    if has_function_privilege('anon', v_rec.oid, 'EXECUTE') then
      raise exception 'FAIL: anon can execute SECURITY DEFINER function public.%(%)',
        v_rec.proname, v_rec.args;
    end if;
  end loop;
  raise notice 'PASS [2]: All SECURITY DEFINER functions have fixed search_path and deny anon EXECUTE';
end $$;

-- ============================================================================
-- 3. Verify static least-privilege grants
-- ============================================================================
do $$
declare
  v_tbl text;
  v_fn text;
begin
  foreach v_tbl in array array[
    'restaurants', 'staff', 'tables', 'table_sessions', 'menu_items',
    'orders', 'order_items', 'payments', 'invoice_sequences', 'webhook_events'
  ] loop
    if has_table_privilege('anon', 'public.' || v_tbl, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_tbl, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_tbl, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_tbl, 'DELETE') then
      raise exception 'FAIL: anon has table privilege on public.%', v_tbl;
    end if;
  end loop;

  foreach v_tbl in array array[
    'table_sessions', 'orders', 'order_items', 'payments', 'invoice_sequences', 'webhook_events'
  ] loop
    if has_table_privilege('authenticated', 'public.' || v_tbl, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE') then
      raise exception 'FAIL: authenticated has direct DML privilege on public.%', v_tbl;
    end if;
  end loop;

  foreach v_fn in array array[
    'public.place_customer_order(text,text,text,jsonb)',
    'public.complete_razorpay_payment(text,text,integer,text,timestamptz)',
    'public.allocate_invoice_number(uuid,timestamptz)',
    'public.require_staff(text[])'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'FAIL: authenticated can execute server-only function %', v_fn;
    end if;
  end loop;

  raise notice 'PASS [3]: Least-privilege table and function grants verified';
end $$;

-- ============================================================================
-- 4. Runtime anon denial across ALL tables & RPCs
-- ============================================================================
set local role anon;

do $$
declare
  v_threw boolean;
  v_tbl text;
begin
  foreach v_tbl in array array[
    'restaurants', 'staff', 'tables', 'table_sessions', 'menu_items',
    'orders', 'order_items', 'payments', 'invoice_sequences', 'webhook_events'
  ] loop
    v_threw := false;
    begin
      execute format('select count(*) from public.%I', v_tbl);
    exception when insufficient_privilege then
      v_threw := true;
    end;
    if not v_threw then
      raise exception 'FAIL: anon could SELECT from public.%', v_tbl;
    end if;
  end loop;

  v_threw := false;
  begin
    perform public.confirm_table_session(gen_random_uuid());
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called confirm_table_session'; end if;

  v_threw := false;
  begin
    perform public.reject_pending_session(gen_random_uuid(), 'fake');
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called reject_pending_session'; end if;

  v_threw := false;
  begin
    perform public.cancel_order(gen_random_uuid(), 'test reason');
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called cancel_order'; end if;

  v_threw := false;
  begin
    perform public.advance_order_status(gen_random_uuid(), 'cooking');
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called advance_order_status'; end if;

  v_threw := false;
  begin
    perform public.start_table_settlement(gen_random_uuid());
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called start_table_settlement'; end if;

  v_threw := false;
  begin
    perform public.reopen_table_session(gen_random_uuid(), 'retry');
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called reopen_table_session'; end if;

  v_threw := false;
  begin
    perform public.fail_payment_attempt(gen_random_uuid(), 'cancelled');
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called fail_payment_attempt'; end if;

  v_threw := false;
  begin
    perform public.record_cash_payment(gen_random_uuid());
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called record_cash_payment'; end if;

  v_threw := false;
  begin
    perform public.place_customer_order(repeat('a', 32), 'idem-key-1234', '', '[]'::jsonb);
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called place_customer_order'; end if;

  v_threw := false;
  begin
    perform public.complete_razorpay_payment('order_x', 'pay_x', 100, 'INR', now());
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called complete_razorpay_payment'; end if;

  v_threw := false;
  begin
    perform public.calculate_gst_breakdown(1000, 5.00);
  exception when insufficient_privilege then v_threw := true; end;
  if not v_threw then raise exception 'FAIL: anon called calculate_gst_breakdown'; end if;

  raise notice 'PASS [4]: Runtime anon denied on all 10 tables and all 11 RPCs';
end $$;

reset role;

-- ============================================================================
-- 5. Full behavioral tests: two restaurants, all 4 staff roles, cancel_order,
--    billing lock/reopen, late Razorpay captures, invoice <= 16 chars & GST
-- ============================================================================
do $$
declare
  -- Restaurants
  v_rest_a uuid := gen_random_uuid();
  v_rest_b uuid := gen_random_uuid();
  -- Auth user IDs
  v_uid_a_admin uuid := gen_random_uuid();
  v_uid_a_kitchen uuid := gen_random_uuid();
  v_uid_a_waiter uuid := gen_random_uuid();
  v_uid_a_billing uuid := gen_random_uuid();
  v_uid_b_admin uuid := gen_random_uuid();
  -- Tables & menu
  v_table_a1 uuid;
  v_token_a1 text;
  v_table_a2 uuid;
  v_token_a2 text;
  v_table_a3 uuid;
  v_token_a3 text;
  v_table_b1 uuid;
  v_token_b1 text;
  v_item_a1 uuid;
  v_item_a2 uuid;
  v_item_b1 uuid;
  -- Order & session vars
  v_res jsonb;
  v_sess_a1 uuid;
  v_sess_a2 uuid;
  v_sess_a3 uuid;
  v_ord_1 uuid;
  v_ord_1_dup uuid;
  v_ord_2 uuid;
  v_ord_3 uuid;
  v_ord_fake uuid;
  v_ord_a3 uuid;
  v_pay_late_reopen uuid;
  v_pay_late_cash uuid;
  v_pay_a3_ok uuid;
  v_pay_a3_old uuid;
  v_paid_count integer;
  v_count integer;
  v_threw boolean;
  v_err text;
  v_tax record;
  v_inv record;
  v_total_a3 integer;
  v_total_a1 integer;
  v_fy text := public.get_indian_fy_short('2026-12-23T12:00:00+05:30');
begin
  -- Create two restaurants
  insert into public.restaurants (id, name, slug, gst_rate_percent, invoice_prefix, gstin)
  values
    (v_rest_a, 'Test Spice A', 'test-spice-a-' || substr(v_rest_a::text, 1, 8), 5.00, 'SRK', '29ABCDE1234F1Z5'),
    (v_rest_b, 'Test Spice B', 'test-spice-b-' || substr(v_rest_b::text, 1, 8), 5.00, 'TSB', null);

  -- Create 5 test auth users (rolled back at end)
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_uid_a_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-admin-' || v_uid_a_admin || '@example.test', '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_a_kitchen, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-kitchen-' || v_uid_a_kitchen || '@example.test', '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_a_waiter, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-waiter-' || v_uid_a_waiter || '@example.test', '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_a_billing, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-billing-' || v_uid_a_billing || '@example.test', '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_b_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b-admin-' || v_uid_b_admin || '@example.test', '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.staff (restaurant_id, user_id, name, email, role)
  values
    (v_rest_a, v_uid_a_admin, 'A Admin', 'a-admin@example.test', 'admin'),
    (v_rest_a, v_uid_a_kitchen, 'A Kitchen', 'a-kitchen@example.test', 'kitchen'),
    (v_rest_a, v_uid_a_waiter, 'A Waiter', 'a-waiter@example.test', 'waiter'),
    (v_rest_a, v_uid_a_billing, 'A Billing', 'a-billing@example.test', 'billing'),
    (v_rest_b, v_uid_b_admin, 'B Admin', 'b-admin@example.test', 'admin');

  insert into public.tables (restaurant_id, label, capacity)
  values (v_rest_a, 'T1', 4) returning id, qr_token into v_table_a1, v_token_a1;
  insert into public.tables (restaurant_id, label, capacity)
  values (v_rest_a, 'T2', 4) returning id, qr_token into v_table_a2, v_token_a2;
  insert into public.tables (restaurant_id, label, capacity)
  values (v_rest_a, 'T3', 4) returning id, qr_token into v_table_a3, v_token_a3;
  insert into public.tables (restaurant_id, label, capacity)
  values (v_rest_b, 'B1', 4) returning id, qr_token into v_table_b1, v_token_b1;

  insert into public.menu_items (restaurant_id, category, name, price_paise, is_available)
  values (v_rest_a, 'Mains', 'Paneer A1', 20000, true) returning id into v_item_a1;
  insert into public.menu_items (restaurant_id, category, name, price_paise, is_available)
  values (v_rest_a, 'Mains', 'Dal A2', 10000, true) returning id into v_item_a2;
  insert into public.menu_items (restaurant_id, category, name, price_paise, is_available)
  values (v_rest_b, 'Mains', 'Curry B1', 25000, true) returning id into v_item_b1;

  -- --- 5a. Customer ordering + idempotency + cross-restaurant menu isolation ---
  v_res := public.place_customer_order(
    v_token_a1, 'idem-a1-first-001', 'first',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'quantity', 1, 'note', 'no onion'))
  );
  if v_res ->> 'status' <> 'pending_confirmation' or (v_res ->> 'duplicate')::boolean then
    raise exception 'FAIL: first order should be pending_confirmation and non-duplicate, got %', v_res;
  end if;
  v_ord_1 := (v_res ->> 'order_id')::uuid;
  v_sess_a1 := (v_res ->> 'table_session_id')::uuid;

  -- Double-tap retry with same idempotency key
  v_res := public.place_customer_order(
    v_token_a1, 'idem-a1-first-001', 'first',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'quantity', 1))
  );
  v_ord_1_dup := (v_res ->> 'order_id')::uuid;
  if v_ord_1_dup <> v_ord_1 or not (v_res ->> 'duplicate')::boolean then
    raise exception 'FAIL: idempotent retry must return original order with duplicate=true, got %', v_res;
  end if;

  -- Second order before confirm is also pending_confirmation
  v_res := public.place_customer_order(
    v_token_a1, 'idem-a1-second-002', '',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a2, 'quantity', 1))
  );
  if v_res ->> 'status' <> 'pending_confirmation' then
    raise exception 'FAIL: order before confirm must stay pending_confirmation, got %', v_res;
  end if;
  v_ord_2 := (v_res ->> 'order_id')::uuid;

  -- Customer at Restaurant A cannot order Restaurant B's menu item
  v_threw := false;
  begin
    perform public.place_customer_order(
      v_token_a1, 'idem-cross-rest-003', '',
      jsonb_build_array(jsonb_build_object('menu_item_id', v_item_b1, 'quantity', 1))
    );
  exception when others then
    if sqlerrm like 'MENU_ITEM_NOT_FOUND%' then v_threw := true; else raise; end if;
  end;
  if not v_threw then raise exception 'FAIL: customer ordered menu item from another restaurant'; end if;

  -- Fake unconfirmed session on table A2
  v_res := public.place_customer_order(
    v_token_a2, 'idem-a2-fake-001', 'prank',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'quantity', 2))
  );
  v_ord_fake := (v_res ->> 'order_id')::uuid;
  v_sess_a2 := (v_res ->> 'table_session_id')::uuid;

  raise notice 'PASS [5a]: Customer ordering, idempotency, and cross-restaurant item blocking verified';

  -- --- 5b. Cross-restaurant RLS & RPC isolation (Restaurant B admin) ---
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_b_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_b_admin::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.restaurants where id = v_rest_a;
  if v_count <> 0 then raise exception 'FAIL: B admin read Restaurant A'; end if;
  select count(*) into v_count from public.orders where restaurant_id = v_rest_a;
  if v_count <> 0 then raise exception 'FAIL: B admin read Restaurant A orders'; end if;
  select count(*) into v_count from public.staff where restaurant_id = v_rest_a;
  if v_count <> 0 then raise exception 'FAIL: B admin read Restaurant A staff'; end if;
  select count(*) into v_count from public.menu_items where restaurant_id = v_rest_a;
  if v_count <> 0 then raise exception 'FAIL: B admin read Restaurant A menu'; end if;

  -- Cross-restaurant RPC attempts must fail
  v_threw := false;
  begin
    perform public.confirm_table_session(v_sess_a1);
  exception when others then
    if sqlerrm like 'SESSION_NOT_FOUND%' then v_threw := true; else raise; end if;
  end;
  if not v_threw then raise exception 'FAIL: B admin confirmed Restaurant A session'; end if;

  v_threw := false;
  begin
    perform public.cancel_order(v_ord_1, 'cross tenant');
  exception when others then
    if sqlerrm like 'ORDER_NOT_FOUND%' then v_threw := true; else raise; end if;
  end;
  if not v_threw then raise exception 'FAIL: B admin cancelled Restaurant A order'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'PASS [5b]: Cross-restaurant RLS and RPC isolation verified';

  -- --- 5c. Kitchen role restrictions ---
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_kitchen::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_kitchen::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.staff;
  if v_count <> 1 then raise exception 'FAIL: kitchen should only see own staff row, saw %', v_count; end if;
  select count(*) into v_count from public.payments;
  if v_count <> 0 then raise exception 'FAIL: kitchen must not read payments'; end if;

  v_threw := false;
  begin perform public.confirm_table_session(v_sess_a1);
  exception when others then if sqlerrm like 'FORBIDDEN%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: kitchen confirmed table session'; end if;

  v_threw := false;
  begin perform public.cancel_order(v_ord_1, 'kitchen try');
  exception when others then if sqlerrm like 'FORBIDDEN%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: kitchen cancelled order'; end if;

  v_threw := false;
  begin perform public.start_table_settlement(v_sess_a1);
  exception when others then if sqlerrm like 'FORBIDDEN%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: kitchen started settlement'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- --- 5d. Waiter confirms table (releases ALL pending orders) & rejects fake table ---
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_waiter::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_waiter::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.payments;
  if v_count <> 0 then raise exception 'FAIL: waiter must not read payments'; end if;

  v_res := public.confirm_table_session(v_sess_a1);
  if (v_res ->> 'released_orders')::integer <> 2 then
    raise exception 'FAIL: confirm should release both pending orders, got %', v_res;
  end if;

  -- Waiter rejects fake session on A2
  v_res := public.reject_pending_session(v_sess_a2, 'No guests seated at T2');
  if v_res ->> 'status' <> 'closed' or v_res ->> 'close_reason' <> 'rejected' then
    raise exception 'FAIL: fake session not closed as rejected, got %', v_res;
  end if;

  -- Waiter cannot start cooking
  v_threw := false;
  begin perform public.advance_order_status(v_ord_1, 'cooking');
  exception when others then if sqlerrm like 'FORBIDDEN%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: waiter moved order to cooking'; end if;

  -- cancel_order requires a non-blank reason
  v_threw := false;
  begin perform public.cancel_order(v_ord_2, '   ');
  exception when others then if sqlerrm like 'INVALID_REASON%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: cancel_order accepted blank reason'; end if;

  -- Waiter cancels unserved order 2 with valid reason
  v_res := public.cancel_order(v_ord_2, 'Dal A2 unavailable');
  if v_res ->> 'status' <> 'cancelled' then
    raise exception 'FAIL: cancel_order did not cancel order 2, got %', v_res;
  end if;

  -- Cancelling already-cancelled order must fail
  v_threw := false;
  begin perform public.cancel_order(v_ord_2, 'duplicate cancel');
  exception when others then if sqlerrm like 'ALREADY_CANCELLED%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: cancelled order was cancelled twice'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Order 3 placed after confirmation goes straight to 'new'
  v_res := public.place_customer_order(
    v_token_a1, 'idem-a1-third-003', '',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a2, 'quantity', 1))
  );
  if v_res ->> 'status' <> 'new' then
    raise exception 'FAIL: order after confirmation should start as new, got %', v_res;
  end if;
  v_ord_3 := (v_res ->> 'order_id')::uuid;

  -- --- 5e. Kitchen cooks ord_1 & ord_3, tries invalid mark served ---
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_kitchen::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_kitchen::text, 'role', 'authenticated')::text, true);

  perform public.advance_order_status(v_ord_1, 'cooking');
  perform public.advance_order_status(v_ord_1, 'ready');

  v_threw := false;
  begin perform public.advance_order_status(v_ord_1, 'served');
  exception when others then if sqlerrm like 'FORBIDDEN%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: kitchen marked order served'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Waiter serves ord_1 and tries cancelling served ord_1 -> MUST FAIL
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_waiter::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_waiter::text, 'role', 'authenticated')::text, true);

  perform public.advance_order_status(v_ord_1, 'served');

  v_threw := false;
  begin perform public.cancel_order(v_ord_1, 'try cancel served');
  exception when others then if sqlerrm like 'CANNOT_CANCEL_SERVED%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: served order was cancelled'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  raise notice 'PASS [5c-5e]: Role checks, confirm-all, reject fake, and cancel_order verified';

  -- --- 5f. Billing lock: blocks unserved, blocks new orders, blocks cancel, reopens ---
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_billing::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_billing::text, 'role', 'authenticated')::text, true);

  -- ord_3 is still 'new' -> settlement must fail
  v_threw := false;
  begin perform public.start_table_settlement(v_sess_a1);
  exception when others then if sqlerrm like 'UNSERVED_ORDERS%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: settlement started while ord_3 unserved'; end if;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Complete ord_3: kitchen -> ready, waiter -> served
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_kitchen::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_kitchen::text, 'role', 'authenticated')::text, true);
  perform public.advance_order_status(v_ord_3, 'cooking');
  perform public.advance_order_status(v_ord_3, 'ready');
  reset role;
  perform set_config('request.jwt.claim.sub', v_uid_a_waiter::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_waiter::text, 'role', 'authenticated')::text, true);
  perform public.advance_order_status(v_ord_3, 'served');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Now billing locks session A1 (ord_1=20000 + ord_3=10000 = 30000; cancelled ord_2 excluded!)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_billing::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_billing::text, 'role', 'authenticated')::text, true);

  v_res := public.start_table_settlement(v_sess_a1);
  if (v_res ->> 'subtotal_paise')::integer <> 30000 or v_res ->> 'status' <> 'billing' then
    raise exception 'FAIL: expected billing lock with subtotal 30000, got %', v_res;
  end if;
  v_total_a1 := (v_res ->> 'total_paise')::integer;

  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Customer order while locked in billing -> MUST FAIL
  v_threw := false;
  begin
    perform public.place_customer_order(
      v_token_a1, 'idem-a1-locked-004', '',
      jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a2, 'quantity', 1))
    );
  exception when others then
    if sqlerrm like 'BILLING_IN_PROGRESS%' then v_threw := true; else raise; end if;
  end;
  if not v_threw then raise exception 'FAIL: customer placed order during billing lock'; end if;

  -- Waiter cancel_order while locked in billing -> MUST FAIL
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_waiter::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_waiter::text, 'role', 'authenticated')::text, true);
  v_threw := false;
  begin perform public.cancel_order(v_ord_1, 'try during billing');
  exception when others then if sqlerrm like 'SESSION_LOCKED%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: cancelled order during billing lock'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Simulate pending online payment, then billing reopens session -> payment marked failed
  select * into v_tax from public.calculate_gst_breakdown(30000, 5.00);
  insert into public.payments (
    restaurant_id, table_session_id, method, status, subtotal_paise, gst_rate_percent,
    cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise,
    razorpay_order_id
  )
  values (
    v_rest_a, v_sess_a1, 'online', 'pending', 30000, 5.00,
    v_tax.cgst_rate_percent, v_tax.sgst_rate_percent, v_tax.cgst_paise, v_tax.sgst_paise,
    v_tax.gst_paise, v_tax.total_paise, 'order_late_reopen_' || substr(v_sess_a1::text, 1, 8)
  )
  returning id into v_pay_late_reopen;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_billing::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_billing::text, 'role', 'authenticated')::text, true);
  v_res := public.reopen_table_session(v_sess_a1, 'Customer switched payment');
  if v_res ->> 'status' <> 'open' or (v_res ->> 'failed_pending_payments')::integer <> 1 then
    raise exception 'FAIL: reopen did not fail pending payment, got %', v_res;
  end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Late Razorpay capture on reopened session -> refund_required, NO invoice, session stays OPEN
  v_res := public.complete_razorpay_payment(
    'order_late_reopen_' || substr(v_sess_a1::text, 1, 8),
    'pay_late_reopen_' || substr(v_sess_a1::text, 1, 8),
    v_total_a1, 'INR', '2026-12-23T12:00:00+05:30'
  );
  if v_res ->> 'outcome' <> 'refund_required' then
    raise exception 'FAIL: late capture after reopen should be refund_required, got %', v_res;
  end if;
  if exists (select 1 from public.payments where id = v_pay_late_reopen and invoice_number is not null) then
    raise exception 'FAIL: refund_required payment must not receive an invoice number';
  end if;
  if (select status from public.table_sessions where id = v_sess_a1) <> 'open' then
    raise exception 'FAIL: late capture must not close reopened session';
  end if;

  -- Duplicate webhook for same late capture -> idempotent already_flagged_refund
  v_res := public.complete_razorpay_payment(
    'order_late_reopen_' || substr(v_sess_a1::text, 1, 8),
    'pay_late_reopen_' || substr(v_sess_a1::text, 1, 8),
    v_total_a1, 'INR', '2026-12-23T12:00:00+05:30'
  );
  if v_res ->> 'outcome' <> 'already_flagged_refund' then
    raise exception 'FAIL: repeat late webhook should return already_flagged_refund, got %', v_res;
  end if;

  -- Now settle A1 by cash while another online attempt is pending
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_billing::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_billing::text, 'role', 'authenticated')::text, true);
  perform public.start_table_settlement(v_sess_a1);
  reset role;

  insert into public.payments (
    restaurant_id, table_session_id, method, status, subtotal_paise, gst_rate_percent,
    cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise,
    razorpay_order_id
  )
  values (
    v_rest_a, v_sess_a1, 'online', 'pending', 30000, 5.00,
    v_tax.cgst_rate_percent, v_tax.sgst_rate_percent, v_tax.cgst_paise, v_tax.sgst_paise,
    v_tax.gst_paise, v_tax.total_paise, 'order_late_cash_' || substr(v_sess_a1::text, 1, 8)
  )
  returning id into v_pay_late_cash;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_billing::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_billing::text, 'role', 'authenticated')::text, true);
  v_res := public.record_cash_payment(v_sess_a1);
  if v_res ->> 'invoice_number' <> 'SRK/' || v_fy || '/00001' then
    raise exception 'FAIL: unexpected first invoice number, got %', v_res;
  end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Late Razorpay capture AFTER cash settlement -> refund_required, STILL only 1 paid invoice
  v_res := public.complete_razorpay_payment(
    'order_late_cash_' || substr(v_sess_a1::text, 1, 8),
    'pay_late_cash_' || substr(v_sess_a1::text, 1, 8),
    v_total_a1, 'INR', '2026-12-23T12:05:00+05:30'
  );
  if v_res ->> 'outcome' <> 'refund_required' then
    raise exception 'FAIL: late capture after cash must be refund_required, got %', v_res;
  end if;
  select count(*) into v_paid_count
  from public.payments where table_session_id = v_sess_a1 and status = 'paid';
  if v_paid_count <> 1 then
    raise exception 'FAIL: expected exactly 1 paid payment on session A1, got %', v_paid_count;
  end if;

  -- --- 5g. Late capture on cancelled attempt while a NEW billing attempt is active,
  --         plus amount/currency mismatch, happy-path online capture, and refunded replay ---
  v_res := public.place_customer_order(
    v_token_a3, 'idem-a3-001', '',
    jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'quantity', 1))
  );
  v_ord_a3 := (v_res ->> 'order_id')::uuid;
  v_sess_a3 := (v_res ->> 'table_session_id')::uuid;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_admin::text, 'role', 'authenticated')::text, true);
  perform public.confirm_table_session(v_sess_a3);
  perform public.advance_order_status(v_ord_a3, 'cooking');
  perform public.advance_order_status(v_ord_a3, 'ready');
  perform public.advance_order_status(v_ord_a3, 'served');
  v_res := public.start_table_settlement(v_sess_a3);
  v_total_a3 := (v_res ->> 'total_paise')::integer;
  reset role;

  select * into v_tax from public.calculate_gst_breakdown(20000, 5.00);
  insert into public.payments (
    restaurant_id, table_session_id, method, status, subtotal_paise, gst_rate_percent,
    cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise,
    razorpay_order_id
  )
  values (
    v_rest_a, v_sess_a3, 'online', 'pending', 20000, 5.00,
    v_tax.cgst_rate_percent, v_tax.sgst_rate_percent, v_tax.cgst_paise, v_tax.sgst_paise,
    v_tax.gst_paise, v_tax.total_paise, 'order_a3_old_' || substr(v_sess_a3::text, 1, 8)
  )
  returning id into v_pay_a3_old;

  -- Admin cancels old payment attempt via fail_payment_attempt
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_uid_a_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_a_admin::text, 'role', 'authenticated')::text, true);
  perform public.fail_payment_attempt(v_pay_a3_old, 'Modal closed by staff');
  reset role;

  -- New pending attempt on same active billing session
  insert into public.payments (
    restaurant_id, table_session_id, method, status, subtotal_paise, gst_rate_percent,
    cgst_rate_percent, sgst_rate_percent, cgst_paise, sgst_paise, gst_paise, total_paise,
    razorpay_order_id
  )
  values (
    v_rest_a, v_sess_a3, 'online', 'pending', 20000, 5.00,
    v_tax.cgst_rate_percent, v_tax.sgst_rate_percent, v_tax.cgst_paise, v_tax.sgst_paise,
    v_tax.gst_paise, v_tax.total_paise, 'order_a3_ok_' || substr(v_sess_a3::text, 1, 8)
  )
  returning id into v_pay_a3_ok;

  -- Old cancelled attempt captured late while new attempt is active -> MUST flag refund_required
  v_res := public.complete_razorpay_payment(
    'order_a3_old_' || substr(v_sess_a3::text, 1, 8),
    'pay_a3_old_' || substr(v_sess_a3::text, 1, 8),
    v_total_a3, 'INR', '2026-12-23T12:10:00+05:30'
  );
  if v_res ->> 'outcome' <> 'refund_required' then
    raise exception 'FAIL: cancelled attempt captured late must be refund_required, got %', v_res;
  end if;
  if (select status from public.table_sessions where id = v_sess_a3) <> 'billing' then
    raise exception 'FAIL: cancelled old capture must not close active billing session';
  end if;

  -- Mark refunded and replay webhook -> must return already_refunded without overwriting
  update public.payments set status = 'refunded', needs_refund = false where id = v_pay_a3_old;
  v_res := public.complete_razorpay_payment(
    'order_a3_old_' || substr(v_sess_a3::text, 1, 8),
    'pay_a3_old_' || substr(v_sess_a3::text, 1, 8),
    v_total_a3, 'INR', '2026-12-23T12:10:00+05:30'
  );
  if v_res ->> 'outcome' <> 'already_refunded' then
    raise exception 'FAIL: replayed webhook after refund must return already_refunded, got %', v_res;
  end if;

  -- Amount mismatch & currency mismatch rejected
  v_threw := false;
  begin
    perform public.complete_razorpay_payment(
      'order_a3_ok_' || substr(v_sess_a3::text, 1, 8), 'pay_bad_amt', v_total_a3 - 1, 'INR', now()
    );
  exception when others then if sqlerrm like 'AMOUNT_MISMATCH%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: amount mismatch was accepted'; end if;

  v_threw := false;
  begin
    perform public.complete_razorpay_payment(
      'order_a3_ok_' || substr(v_sess_a3::text, 1, 8), 'pay_bad_cur', v_total_a3, 'USD', now()
    );
  exception when others then if sqlerrm like 'CURRENCY_MISMATCH%' then v_threw := true; else raise; end if; end;
  if not v_threw then raise exception 'FAIL: currency mismatch was accepted'; end if;

  -- Valid online capture closes session & assigns sequential invoice #00002
  v_res := public.complete_razorpay_payment(
    'order_a3_ok_' || substr(v_sess_a3::text, 1, 8),
    'pay_a3_ok_' || substr(v_sess_a3::text, 1, 8),
    v_total_a3, 'INR', '2026-12-23T12:12:00+05:30'
  );
  if v_res ->> 'outcome' <> 'paid' or v_res ->> 'invoice_number' <> 'SRK/' || v_fy || '/00002' then
    raise exception 'FAIL: valid online capture did not settle cleanly, got %', v_res;
  end if;
  if (select status from public.table_sessions where id = v_sess_a3) <> 'closed' then
    raise exception 'FAIL: session A3 did not close after valid online capture';
  end if;

  -- Repeat delivery returns already_paid
  v_res := public.complete_razorpay_payment(
    'order_a3_ok_' || substr(v_sess_a3::text, 1, 8),
    'pay_a3_ok_' || substr(v_sess_a3::text, 1, 8),
    v_total_a3, 'INR', '2026-12-23T12:12:00+05:30'
  );
  if v_res ->> 'outcome' <> 'already_paid' then
    raise exception 'FAIL: repeat valid webhook must return already_paid, got %', v_res;
  end if;

  raise notice 'PASS [5f-5g]: Billing lock, reopen, cash settlement, late captures, mismatch checks, and idempotency verified';

  -- --- 5h. Longest invoice number (16 chars), overflow, prefix limit, GST rounding ---
  update public.restaurants set invoice_prefix = 'AAAA' where id = v_rest_b;

  v_threw := false;
  begin
    update public.restaurants set invoice_prefix = 'ABCDE' where id = v_rest_b;
  exception when check_violation then
    v_threw := true;
  end;
  if not v_threw then raise exception 'FAIL: 5-char invoice_prefix was allowed'; end if;

  insert into public.invoice_sequences (restaurant_id, financial_year, last_number)
  values (v_rest_b, v_fy, 99998);

  select * into v_inv from public.allocate_invoice_number(v_rest_b, '2026-12-23T12:00:00+05:30');
  if v_inv.invoice_number <> 'AAAA/' || v_fy || '/99999' or char_length(v_inv.invoice_number) <> 16 then
    raise exception 'FAIL: expected 16-char invoice, got %', v_inv.invoice_number;
  end if;

  v_threw := false;
  begin
    perform public.allocate_invoice_number(v_rest_b, '2026-12-23T12:00:00+05:30');
  exception when others then
    v_err := sqlerrm;
    if v_err like 'INVOICE_SEQUENCE_EXHAUSTED%' then v_threw := true; else raise; end if;
  end;
  if not v_threw then raise exception 'FAIL: sequence past 99999 was allowed'; end if;

  select * into v_tax from public.calculate_gst_breakdown(101, 5.00);
  if v_tax.cgst_paise <> 3 or v_tax.sgst_paise <> 3 or v_tax.gst_paise <> 6 or v_tax.total_paise <> 107 then
    raise exception 'FAIL: GST breakdown mismatch for 101p @ 5%%: %', row_to_json(v_tax);
  end if;

  select * into v_tax from public.calculate_gst_breakdown(20, 5.00);
  if v_tax.cgst_paise <> 1 or v_tax.sgst_paise <> 1 or v_tax.gst_paise <> 2 or v_tax.total_paise <> 22 then
    raise exception 'FAIL: GST breakdown mismatch for 20p @ 5%%: %', row_to_json(v_tax);
  end if;

  raise notice 'PASS [5h]: Longest 16-char invoice, prefix/overflow limits, and GST parity verified';
end $$;

rollback;
