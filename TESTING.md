# Live Integration Testing Checklist (`TESTING.md`)

Everything listed below has **NOT been tested against a live Supabase project or Razorpay test mode** yet because keys are not configured. Do **not** treat these flows as verified until you run each check below.

---

## 1. Supabase Schema, RLS & RPC Security (Phase 1)

- [ ] **Migrations apply cleanly** in a fresh Supabase project (SQL Editor, in order):
  1. `supabase/migrations/202612230001_schema.sql`
  2. `supabase/migrations/202612230002_security_and_rpcs.sql`
  3. `supabase/migrations/202612230003_storage.sql`
  4. `supabase/seed.sql`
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

## 5. Pending Future Phases

- [ ] **Phase 3:** Waiter screen (`/waiter`), `confirm_table_session`, `reject_pending_session`, `cancel_order`, billing lock/reopen, cash payment, and sequential GST invoice receipt.
- [ ] **Phase 4:** Admin CRUD (`/admin`), Storage image upload (`menu-images`), GSTIN/GST rate/prefix settings, table QR generation & token rotation.
- [ ] **Phase 5:** Razorpay test-mode Checkout, webhook signature verification (`x-razorpay-signature`), `webhook_events` deduplication, late capture `refund_required` alerts, and `/admin/reports`.
