# Live Integration Testing Checklist (`TESTING.md`)

Everything listed below has **NOT been tested against a live Supabase project or Razorpay test mode** yet because keys are not configured. Do **not** treat these flows as verified until you run each check below.

---

## 1. Supabase Schema, RLS & RPC Security (Phase 1)

- [ ] **Migrations apply cleanly** in a fresh Supabase project (SQL Editor, in order):
  1. `supabase/migrations/202612230001_schema.sql`
  2. `supabase/migrations/202612230002_security_and_rpcs.sql`
  3. `supabase/migrations/202612230003_storage.sql`
  4. `supabase/migrations/202612230004_protect_last_admin.sql`
  5. `supabase/seed.sql`
- [ ] **Security & business-logic SQL test passes:**
  - Run `supabase/tests/rls_and_rpc_security.sql` in SQL Editor.
  - Expected: completes with zero errors and rolls back leaving **zero** test rows behind (check `restaurants`, `staff`, `auth.users`, `invoice_sequences`).
  - Covers: RLS on all 10 tables, fixed `search_path`, `anon` denial on all tables & RPCs, all 4 staff roles, two-restaurant isolation, `cancel_order`, billing lock/reopen, late Razorpay captures (`refund_required` / `already_flagged_refund` / `already_refunded`), `AMOUNT_MISMATCH`, `CURRENCY_MISMATCH`, 16-char invoice limit, and CGST/SGST parity.
- [ ] **Storage bucket `menu-images` exists** with public read and 5 MB JPEG/PNG/WebP limit.

---

## 2. Staff Auth, Login & Role Guards (Phase 2)

Prerequisites: create Auth users in Supabase Dashboard → Authentication → Users, and link them in `public.staff` with roles `admin`, `kitchen`, `waiter`, and `billing` for Restaurant `11111111-1111-4111-8111-111111111111`.

- [ ] Unauthenticated visit to `/kitchen` redirects to `/login?next=/kitchen`.
- [ ] Unauthenticated `GET /api/kitchen/orders` and `POST /api/kitchen/orders/<id>/status` return `401`.
- [ ] Signing in with an Auth user that has **no** active `public.staff` row signs them out and returns `403`.
- [ ] Signing in as `kitchen` redirects to `/kitchen`; visiting `/admin` or `/billing` redirects to `/unauthorized` (once those screens exist).
- [ ] Signing in as `waiter` or `billing` and opening `/kitchen` redirects to `/unauthorized`, and `GET /api/kitchen/orders` returns `403`.
- [ ] `POST /api/auth/logout` clears the session and redirects back to `/login`.
- [ ] Open-redirect check: `/login?next=https://evil.example` and `/login?next=//evil.example` ignore `next` and redirect to the staff member's default screen.

---

## 3. Customer QR Ordering (Phase 2)

Prerequisites: copy a real `qr_token` from `SELECT label, qr_token FROM public.tables;` in Supabase.

- [ ] Visiting `/t/<invalid-token>` shows a clean error (`400`/`404`) and does not leak table or menu data.
- [ ] Visiting `/t/<valid-token>` loads Spice Route Kitchen menu in ₹, veg filter, search, and category tabs.
- [ ] Adding items + per-item notes + order note and placing the **first order** creates a `table_sessions` row with `confirmed_at = NULL` and order status `pending_confirmation`.
- [ ] Double-tapping / replaying `POST /api/customer/orders` with the same `idempotencyKey` returns `duplicate: true` and does **not** create a second order.
- [ ] Tampering with a request body to include `pricePaise: 1` or `subtotalPaise: 1` is ignored; server computes prices from `menu_items`.
- [ ] Placing an order using a `menuItemId` from another restaurant or an unavailable item (`is_available = false`) fails with `404`/`409`.
- [ ] Placing an order while the table session is locked in `billing` returns `409` (`BILLING_IN_PROGRESS`) and disables checkout in the UI.
- [ ] Exceeding rate limits on `/api/customer/menu`, `/api/customer/status`, or `/api/customer/orders` returns `429` with `Retry-After`.
- [ ] Customer Orders tab shows live status updates (polling every 5s) and running CGST/SGST bill estimate strictly for the active session (never past closed sessions or other tables).

---

## 4. Protected Live Kitchen Queue (Phase 2)

- [ ] Newly confirmed (`new`) orders appear on `/kitchen` via Supabase Realtime (and within 10s via fallback polling if Realtime is disconnected).
- [ ] Per-item notes and overall order notes render clearly on order cards.
- [ ] Clicking **Start Cooking** moves `new → cooking` via `advance_order_status` RPC and persists on refresh.
- [ ] Clicking **Mark Ready** moves `cooking → ready` via `advance_order_status` RPC.
- [ ] Calling `POST /api/kitchen/orders/<id>/status` with `targetStatus: "served"` returns `400`, and calling `advance_order_status(..., 'served')` as `kitchen` fails in Postgres (`FORBIDDEN`).
- [ ] Orders belonging to a second restaurant never appear on `/kitchen` for Restaurant A staff.

---

## 5. Waiter Desk (Phase 3)

- [ ] Unauthenticated visit to `/waiter` redirects to `/login?next=/waiter`; `kitchen` and `billing` accounts redirect to `/unauthorized` (API returns `403`).
- [ ] First order (and any follow-up order before confirmation) appears on `/waiter` under **Confirm First Order** and does **NOT** appear on `/kitchen` (`GET /api/kitchen/orders` excludes `pending_confirmation`).
- [ ] Clicking **Confirm & Send** opens a confirmation modal; confirming releases **all** pending orders for that table session to `new`, and they appear on `/kitchen` immediately.
- [ ] Rapidly double-clicking **Confirm & Send**, **Reject & Close**, or **Cancel Order** sends only a single request (`inFlightRef` + modal busy state + DB locks).
- [ ] Clicking **Reject Fake** requires a reason (≥ 3 chars), cancels all pending orders, closes the session with `close_reason = 'rejected'`, and leaves the table free for a new session.
- [ ] Orders in `ready` appear under **Ready to Serve**; **Mark Served** calls `advance_order_status(..., 'served')`.
- [ ] Cancelling an unserved order (`new`, `cooking`, or `ready`) requires a reason, marks it `cancelled`, and excludes it from billing. Cancelling a `served` order or an order inside a `billing`-locked session fails (`409`).
- [ ] Realtime updates refresh `/waiter` when new orders arrive or kitchen marks orders `ready` (with 10s fallback polling).

---

## 6. Billing Desk & Printable GST Invoices (Phase 3)

- [ ] Unauthenticated visit to `/billing` or `/billing/invoice/<id>` redirects to `/login`; `kitchen` and `waiter` accounts redirect to `/unauthorized` (APIs return `403`).
- [ ] Tables with any unserved order (`pending_confirmation`, `new`, `cooking`, `ready`) disable **Lock Table & Start Billing** and API returns `409` (`UNSERVED_ORDERS`).
- [ ] Clicking **Lock Table & Start Billing** opens a confirmation modal; confirming transitions session to `billing` and pauses new customer orders (`BILLING_IN_PROGRESS`).
- [ ] Clicking **Reopen Table** opens a confirmation modal (optional reason), returns the session to `open`, and marks any pending online payment attempts `failed`.
- [ ] Clicking **Mark Cash Paid** opens a confirmation modal displaying the final ₹ total; confirming double-click safely records cash payment, allocates sequential invoice `SRK/<YY-YY>/00001` (≤ 16 chars), marks leftover pending online attempts `failed`, closes the session (`close_reason = 'paid'`), and links directly to `/billing/invoice/<paymentId>`.
- [ ] Opening `/billing/invoice/<paymentId>` displays legal name, address, GSTIN snapshot, invoice number, IST date/time, table label, payment method, line items, subtotal, separate CGST/SGST, total GST, and grand total in ₹.
- [ ] Switching between **80mm Receipt** and **A4 Tax Invoice** and clicking **Print Invoice** prints cleanly with no clipped text, toolbar hidden (`print:hidden`), and matching `@page` size on both a narrow receipt printer and an A4 sheet.
- [ ] Cross-restaurant check: billing/admin user from Restaurant B gets `404` when opening `/billing/invoice/<restaurant-A-payment-id>` or calling `/api/billing/invoices/<id>`.

---

## 7. Admin Console, QR Codes & Staff Lifecycle (Phase 4)

- [ ] Unauthenticated visit to `/admin` or `/admin/tables/<id>/print` redirects to `/login`; `kitchen`, `waiter`, and `billing` accounts redirect to `/unauthorized` and receive `403` on every `/api/admin/**` route.
- [ ] Cross-restaurant check: Admin of Restaurant B cannot view, edit, delete, upload into, rotate QR for, or manage staff of Restaurant A.
- [ ] **First admin bootstrap:** Follow README Step 4 to create the first admin Auth user + `public.staff` row and verify login redirects to `/admin`.
- [ ] **Menu & image uploads:**
  - Create/edit dish with ₹ price and toggle Sold Out / Available; verify `/t/<qrToken>` hides Sold Out dishes.
  - Upload valid JPEG, PNG, and WebP images (< 5 MB) and verify they render from `menu-images`.
  - Try uploading an SVG/HTML file renamed to `.jpg` and a > 5 MB file — both must be rejected by `/api/admin/menu/upload`.
  - Change a dish price while an order is open and verify the open order and past invoices keep their original snapshotted `unit_price_paise`.
- [ ] **GST & restaurant settings:**
  - Change GST rate (e.g. `5%` → `12%`) and GSTIN; verify open `table_sessions` and paid `payments` keep their original snapshotted GST rate & GSTIN, while new table visits pick up the new rate.
  - Verify 5-char invoice prefix and invalid GSTIN are rejected.
- [ ] **Tables & QR codes:**
  - Create a table, preview QR, download PNG & SVG, open `/admin/tables/<id>/print` and verify card scans to `/t/<random-token>`.
  - Click **Regenerate QR** → verify confirmation modal warns old QR stops working; after confirming, verify the old URL returns `404` and the new QR opens the menu.
- [ ] **Staff creation, deactivation & last-admin protection:**
  - Create a new `waiter` account in `/admin` (confirm service role key is never present in browser network/bundle).
  - Deactivate that waiter while they are logged in → verify their very next request to `/waiter` or `/api/waiter/overview` is blocked immediately and Auth refresh fails (banned).
  - Reactivate the waiter → verify login works again.
  - Attempt to deactivate or demote the **last active admin** (via UI or direct API/SQL call) → must be rejected with `409` / `LAST_ADMIN_PROTECTED` (including under two concurrent requests).
  - Deleting a menu item referenced by past orders returns `409` prompting to mark it unavailable instead.

---

## 8. Razorpay Test Mode, Webhooks, Refunds, IST Reports & Shared Rate Limiting (Phase 5)

Prerequisites: Razorpay **Test Mode** keys (`rzp_test_...`), webhook tunnel/endpoint pointing to `/api/webhooks/razorpay`, and Upstash Redis REST credentials.

- [ ] **Live-key guardrail:** Confirm setting `RAZORPAY_KEY_ID=rzp_live_...` is refused (`assertRazorpayTestKey`).
- [ ] **Guest online payment only after billing lock:**
  - While session is `open`, `POST /api/customer/payments/create-order` returns `409` (`SESSION_NOT_LOCKED`) and **Pay Online** button is hidden.
  - After billing locks the table to `billing`, the guest sees **Pay ₹… Online (Test Mode)** on `/t/<qrToken>` (Orders tab).
  - Tampering with client request body to include `amount: 100` is ignored; server computes the bill from served `order_items` + snapshotted GST.
- [ ] **Server-only verification:**
  - Completing test-mode Checkout triggers `POST /api/customer/payments/verify`, which checks HMAC signature **and** calls `razorpay.payments.fetch(...)` to confirm `captured`, `order_id`, `INR`, and exact `amount` before closing the session and issuing an invoice.
  - If Razorpay returns `authorized` (not yet `captured`), API returns `202 pending_verification` and does **NOT** close the session.
  - Dismissing Checkout triggers `POST /api/customer/payments/fail`, marking the pending attempt `failed`.
- [ ] **Webhooks (Test Mode Dashboard / ngrok / Vercel preview):**
  - Unsigned or invalid `x-razorpay-signature` returns `401` and is not processed.
  - Replaying the same `x-razorpay-event-id` returns `200 { duplicate: true }` without double-invoicing.
  - Out-of-order `payment.failed` after `payment.captured` leaves the payment `paid`.
  - Wrong-amount or wrong-currency `payment.captured` returns `400`, logs `webhook_events.status = 'failed'`, and does **not** close the session.
  - Late capture after session reopened, cash-settled, or Checkout dismissed flags the payment `refund_required` with **no** second invoice and appears in `/admin` → **Refunds**.
  - Clicking **Mark Refunded** in `/admin` only updates the DB manually (never sends an automatic Razorpay refund).
- [ ] **IST Sales & GST Reports (`/admin/reports`):**
  - Create paid cash & online payments around midnight IST (e.g. `18:20 UTC` = `23:50 IST` vs `18:40 UTC` = `00:10 IST` next day) and verify they bucket into the correct **India Standard Time** calendar dates.
  - Verify totals match Cash + Online, CGST === SGST, GST === CGST + SGST, and CSV export matches the table.
  - Verify non-admin roles receive `403` / `/unauthorized`.
- [ ] **Shared Production Rate Limiter (Upstash Redis):**
  - Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
  - Confirm hitting `/api/customer/orders` or `/api/customer/payments/create-order` past the limit returns `429` consistently across multiple server instances/restarts.
- [ ] **Deployment (NOT done yet):** Vercel deployment & live webhook URL testing remain pending until you approve deployment.
