# Spice Route Kitchen — QR Table Ordering

Mobile-first restaurant QR table-ordering web app built with Next.js (App Router), TypeScript, Tailwind CSS, Supabase (PostgreSQL, Auth, Realtime, Storage), Razorpay (test mode), and `qrcode`.

All prices are displayed in **₹** and stored in integer **paise** (`100` paise = `₹1`). Default GST is **5%** (configurable per restaurant), calculated separately as **CGST** (2.5%) and **SGST** (2.5%) with identical half-up rounding and summed into total GST.

---

## Project Status

- **Phase 1 (Complete):** Project scaffold, `.env.example`, Supabase clients, currency/GST/invoice helpers, pluggable rate limiter, 10-table SQL schema, hardened RLS & `SECURITY DEFINER` RPCs, Storage bucket, seed data, unit + SQL contract tests.
- **Phase 2 (Next):** Staff login (`/login`), role guards, customer ordering (`/t/[qrToken]`), and protected live kitchen queue (`/kitchen`).
- **Phase 3:** Waiter screen (`/waiter`) and billing with GST invoices (`/billing`).
- **Phase 4 (Complete in code):** Admin console (`/admin`), menu CRUD + validated image upload (`menu-images`), GSTIN/GST/prefix settings, table QR generation/print/rotation, staff creation (server-only service role key), and last-admin protection trigger.
- **Phase 5 (Next):** Razorpay test-mode checkout, idempotent webhooks, reports, and Vercel deployment.

---

## Local Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` (never commit `.env.local` — it is excluded by `.gitignore`):

```bash
cp .env.example .env.local
```

Fill in:
- `NEXT_PUBLIC_APP_URL` — `http://localhost:3000` locally (or your deployed domain in production)
- `NEXT_PUBLIC_SUPABASE_URL` — Supabase Project Settings → API
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase anon public key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (**server-only**)
- `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — Razorpay Test Mode keys (needed in Phase 5)

### 3. Apply database migrations & seed data (Supabase)

In the **Supabase Dashboard → SQL Editor**, run these files in order:

1. `supabase/migrations/202612230001_schema.sql` — 10 tables, constraints, indexes
2. `supabase/migrations/202612230002_security_and_rpcs.sql` — RLS, privilege revocations, all RPC functions
3. `supabase/migrations/202612230003_storage.sql` — `menu-images` bucket and admin-only policies
4. `supabase/migrations/202612230004_protect_last_admin.sql` — trigger preventing deactivation/demotion of the last active admin
5. `supabase/seed.sql` — **Spice Route Kitchen**, 6 tables with random QR tokens, 16 menu items in ₹

### 4. Create the first admin account (bootstrap)

Because `/admin` requires an existing active `admin` staff account, you bootstrap the **first** admin once in Supabase:

1. Open **Supabase Dashboard → Authentication → Users → Add user → Create new user**.
2. Enter your admin email and a strong password, and check **Auto Confirm User**.
3. Copy the newly created user's **UUID** (`id` column).
4. Open **SQL Editor** and run (replacing `<AUTH_USER_UUID>`, name, and email):

```sql
insert into public.staff (restaurant_id, user_id, name, email, role, is_active)
values (
  '11111111-1111-4111-8111-111111111111',
  '<AUTH_USER_UUID>',
  'Owner Admin',
  'owner@spiceroutekitchen.example',
  'admin',
  true
);
```

5. Sign in at `http://localhost:3000/login` — you will be redirected to `/admin`, where you can create additional `kitchen`, `waiter`, `billing`, and backup `admin` staff accounts directly from the **Staff** tab (using the server-only `SUPABASE_SERVICE_ROLE_KEY`).

> Never put `SUPABASE_SERVICE_ROLE_KEY` in any `NEXT_PUBLIC_*` variable or client code. The first admin trigger (`trg_protect_last_active_admin`) ensures your last active admin cannot be accidentally deactivated or demoted.

### 5. Run checks and dev server

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run dev
```

Open `http://localhost:3000`.

---

## Security & GST Highlights

- **RLS on all 10 tables:** `restaurants`, `staff`, `tables`, `table_sessions`, `menu_items`, `orders`, `order_items`, `payments`, `invoice_sequences`, `webhook_events`.
- **Zero `anon` privileges:** `anon` has no table grants and cannot execute any SQL function. Customer requests go through validated server routes using `SUPABASE_SERVICE_ROLE_KEY`.
- **Hardened `SECURITY DEFINER` RPCs:** Every function sets `search_path = public, pg_temp`, revokes `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`, and grants only the minimum role required.
- **No direct order/session updates:** Staff mutate orders/sessions exclusively through role-checked RPCs (`confirm_table_session`, `reject_pending_session`, `cancel_order`, `advance_order_status`, `start_table_settlement`, `reopen_table_session`, `fail_payment_attempt`, `record_cash_payment`).
- **Invoice numbers ≤ 16 chars:** Format `PREFIX/YY-YY/NNNNN` (e.g. `SRK/26-27/00001`), prefix restricted to 1–4 uppercase alphanumeric characters, sequence capped at `99999`. Allocated only when payment becomes `paid`.
- **Late online payments:** Captured Razorpay payments arriving after a session is reopened, closed, settled by cash, or failed are flagged `refund_required` without closing the session or creating a second invoice.

---

## Database Security Test (Run on Live Supabase)

Once your Supabase project is set up, run `supabase/tests/rls_and_rpc_security.sql` in the SQL Editor (it runs inside `BEGIN; ... ROLLBACK;`). It verifies:
- RLS is enabled on all 10 tables
- Every `SECURITY DEFINER` function has a fixed `search_path` and denies `anon`
- `authenticated` cannot call `service_role`-only RPCs or update `orders`/`table_sessions` directly
- Runtime `SET LOCAL ROLE anon` calls fail with `insufficient_privilege`
- Longest invoice format (`AAAA/26-27/99999`, 16 chars) and overflow rejection
- CGST/SGST separate half-rate rounding consistency

> **Note:** Until live Supabase keys are configured, `supabase/tests/rls_and_rpc_security.sql` and live Supabase connections are **untested**. Static SQL contract checks run under `npm run test`.
