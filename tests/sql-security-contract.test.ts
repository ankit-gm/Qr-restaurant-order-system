import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Static contract tests against SQL migrations on disk.
 * NOTE: These do NOT replace running supabase/tests/rls_and_rpc_security.sql
 * against a live PostgreSQL / Supabase instance once project keys are configured.
 */

const MIGRATIONS_DIR = path.resolve(__dirname, '../supabase/migrations');
const schemaSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612230001_schema.sql'),
  'utf8'
);
const securitySql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612230002_security_and_rpcs.sql'),
  'utf8'
);
const seedSql = fs.readFileSync(
  path.resolve(__dirname, '../supabase/seed.sql'),
  'utf8'
);
const liveTestSql = fs.readFileSync(
  path.resolve(__dirname, '../supabase/tests/rls_and_rpc_security.sql'),
  'utf8'
);

const ALL_TABLES = [
  'restaurants',
  'staff',
  'tables',
  'table_sessions',
  'menu_items',
  'orders',
  'order_items',
  'payments',
  'invoice_sequences',
  'webhook_events',
];

describe('SQL schema & security migration contract checks', () => {
  it('enables RLS on all 10 tables', () => {
    for (const table of ALL_TABLES) {
      expect(securitySql).toContain(
        `alter table public.${table} enable row level security;`
      );
    }
  });

  it('revokes all table privileges from public, anon, and authenticated first', () => {
    expect(securitySql).toMatch(/revoke all on table[\s\S]*?from public, anon, authenticated;/);
    expect(securitySql).not.toMatch(/grant\s+(select|insert|update|delete|all)\s+on\s+table[^;]*?\bto\s+[^;]*\banon\b/i);
  });

  it('grants no direct INSERT/UPDATE/DELETE to authenticated on protected operational tables', () => {
    const protectedTables = [
      'table_sessions',
      'orders',
      'order_items',
      'payments',
      'invoice_sequences',
      'webhook_events',
    ];
    for (const table of protectedTables) {
      const regex = new RegExp(
        `grant\\s+[^;]*(insert|update|delete|all)[^;]*public\\.${table}\\b[^;]*to\\s+authenticated\\b`,
        'i'
      );
      expect(securitySql).not.toMatch(regex);
    }
  });

  it('ensures every SECURITY DEFINER function sets search_path and revokes from public, anon, authenticated', () => {
    const fnBlocks = securitySql.split(/create or replace function public\./i).slice(1);
    expect(fnBlocks.length).toBeGreaterThanOrEqual(10);

    for (const block of fnBlocks) {
      const nameMatch = block.match(/^([a-z0-9_]+)\s*\(/i);
      expect(nameMatch).not.toBeNull();
      const fnName = nameMatch![1];

      if (/security definer/i.test(block)) {
        expect(block, `${fnName} must set fixed search_path`).toMatch(
          /set search_path = public, pg_temp/i
        );
        expect(block, `${fnName} must revoke EXECUTE from public, anon, authenticated`).toMatch(
          new RegExp(
            `revoke all on function public\\.${fnName}\\([^)]*\\) from public, anon, authenticated;`,
            'i'
          )
        );
      }
    }
  });

  it('restricts server-only RPCs to service_role only (never anon or authenticated)', () => {
    const serverOnly = [
      'allocate_invoice_number',
      'place_customer_order',
      'complete_razorpay_payment',
    ];
    for (const fn of serverOnly) {
      expect(securitySql).toMatch(
        new RegExp(
          `grant execute on function public\\.${fn}\\([^)]*\\) to service_role;`,
          'i'
        )
      );
      expect(securitySql).not.toMatch(
        new RegExp(
          `grant execute on function public\\.${fn}\\([^)]*\\) to (anon|authenticated|public)\\b`,
          'i'
        )
      );
    }
  });

  it('never grants any function EXECUTE to anon or public', () => {
    expect(securitySql).not.toMatch(/grant execute on function[^;]*?\bto\s+[^;]*\b(anon|public)\b/i);
  });

  it('enforces invoice number <= 16 chars, prefix 1-4 chars, and sequence <= 99999', () => {
    expect(schemaSql).toContain("invoice_prefix ~ '^[A-Z0-9]{1,4}$'");
    expect(schemaSql).toContain('char_length(invoice_number) <= 16');
    expect(schemaSql).toContain('last_number between 0 and 99999');
  });

  it('enforces separate equal CGST/SGST and prevents duplicate paid invoices per session', () => {
    expect(schemaSql).toContain('cgst_paise = sgst_paise');
    expect(schemaSql).toContain('gst_paise = cgst_paise + sgst_paise');
    expect(schemaSql).toContain('create unique index one_paid_payment_per_session');
    expect(schemaSql).toContain('create unique index one_active_session_per_table');
    expect(schemaSql).toContain('unique (table_id, idempotency_key)');
  });

  it('includes refund_required handling for late payments and cancel_order with required reason', () => {
    expect(securitySql).toContain('create or replace function public.cancel_order(');
    expect(securitySql).toContain('CANNOT_CANCEL_SERVED');
    expect(securitySql).toContain('SESSION_LOCKED');
    expect(securitySql).toContain('NO_BILLABLE_ORDERS');
    expect(securitySql).toContain('refund_required');
    expect(securitySql).toContain('already_refunded');
    expect(securitySql).toContain('Late online capture after session was reopened');
    expect(securitySql).toContain('Late online capture on a cancelled/failed payment attempt');
    expect(securitySql).toContain('create or replace function public.fail_payment_attempt(');
  });

  it('avoids pgcrypto search_path issues by using built-in gen_random_uuid()', () => {
    expect(schemaSql).not.toContain('gen_random_bytes');
    expect(seedSql).not.toContain('gen_random_bytes');
    expect(schemaSql).toContain('gen_random_uuid()');
    expect(seedSql).toContain('gen_random_uuid()');
  });

  it('live SQL verification script rolls back cleanly and covers anon, all 4 roles, two restaurants, cancel_order, billing lock, and late Razorpay captures', () => {
    expect(liveTestSql).toMatch(/^[\s\S]*\bbegin;/i);
    expect(liveTestSql).toMatch(/\brollback;\s*$/i);
    // Must not swallow FAIL exceptions with an unguarded `when others`
    expect(liveTestSql).not.toMatch(/exception\s+when\s+others\s+then\s+raise\s+notice/i);

    // Covers anon, all 4 staff roles, and 2 restaurants
    expect(liveTestSql).toContain('set local role anon;');
    for (const role of ['admin', 'kitchen', 'waiter', 'billing']) {
      expect(liveTestSql).toContain(`'${role}'`);
    }
    expect(liveTestSql).toContain('v_rest_a');
    expect(liveTestSql).toContain('v_rest_b');

    // Covers cancel_order, billing lock/reopen, and late Razorpay captures
    expect(liveTestSql).toContain('CANNOT_CANCEL_SERVED');
    expect(liveTestSql).toContain('INVALID_REASON');
    expect(liveTestSql).toContain('ALREADY_CANCELLED');
    expect(liveTestSql).toContain('BILLING_IN_PROGRESS');
    expect(liveTestSql).toContain('SESSION_LOCKED');
    expect(liveTestSql).toContain('UNSERVED_ORDERS');
    expect(liveTestSql).toContain('already_flagged_refund');
    expect(liveTestSql).toContain('already_refunded');
    expect(liveTestSql).toContain('AMOUNT_MISMATCH');
    expect(liveTestSql).toContain('CURRENCY_MISMATCH');
    expect(liveTestSql).toContain('INVOICE_SEQUENCE_EXHAUSTED');
  });
});
