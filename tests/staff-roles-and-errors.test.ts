import { describe, expect, it } from 'vitest';
import {
  canAccessRoute,
  getDefaultRouteForRole,
  sanitizeNextPath,
} from '@/lib/staff-roles';
import { mapRpcError } from '@/lib/supabase/rpc-errors';

describe('staff role routing & open-redirect protection', () => {
  it('maps each role to its default home route', () => {
    expect(getDefaultRouteForRole('kitchen')).toBe('/kitchen');
    expect(getDefaultRouteForRole('waiter')).toBe('/waiter');
    expect(getDefaultRouteForRole('billing')).toBe('/billing');
    expect(getDefaultRouteForRole('admin')).toBe('/admin');
  });

  it('enforces route access per role', () => {
    expect(canAccessRoute('kitchen', '/kitchen')).toBe(true);
    expect(canAccessRoute('kitchen', '/waiter')).toBe(false);
    expect(canAccessRoute('kitchen', '/billing')).toBe(false);
    expect(canAccessRoute('kitchen', '/admin')).toBe(false);

    expect(canAccessRoute('waiter', '/waiter')).toBe(true);
    expect(canAccessRoute('waiter', '/kitchen')).toBe(false);

    expect(canAccessRoute('billing', '/billing')).toBe(true);
    expect(canAccessRoute('billing', '/kitchen')).toBe(false);

    expect(canAccessRoute('admin', '/kitchen')).toBe(true);
    expect(canAccessRoute('admin', '/waiter')).toBe(true);
    expect(canAccessRoute('admin', '/billing')).toBe(true);
    expect(canAccessRoute('admin', '/admin/reports')).toBe(true);
  });

  it('sanitizes ?next= redirects to prevent open redirects', () => {
    expect(sanitizeNextPath('/kitchen', '/admin')).toBe('/kitchen');
    expect(sanitizeNextPath('/billing?tab=open', '/admin')).toBe('/billing?tab=open');
    expect(sanitizeNextPath('https://evil.example', '/kitchen')).toBe('/kitchen');
    expect(sanitizeNextPath('//evil.example/phish', '/kitchen')).toBe('/kitchen');
    expect(sanitizeNextPath('/\\evil.example', '/kitchen')).toBe('/kitchen');
    expect(sanitizeNextPath('', '/kitchen')).toBe('/kitchen');
    expect(sanitizeNextPath(null, '/kitchen')).toBe('/kitchen');
  });
});

describe('mapRpcError', () => {
  it('maps known database error codes to safe HTTP statuses', () => {
    expect(mapRpcError('BILLING_IN_PROGRESS: locked').status).toBe(409);
    expect(mapRpcError('INVALID_QR_TOKEN').status).toBe(404);
    expect(mapRpcError('FORBIDDEN: role kitchen not allowed').status).toBe(403);
    expect(mapRpcError('CANNOT_CANCEL_SERVED: nope').status).toBe(409);
    expect(mapRpcError('AMOUNT_MISMATCH: bad').status).toBe(400);
    expect(mapRpcError('ITEM_UNAVAILABLE: Paneer Tikka is currently unavailable')).toEqual({
      status: 409,
      code: 'ITEM_UNAVAILABLE',
      message: 'Paneer Tikka is currently unavailable',
    });
  });

  it('falls back to a generic 500 without leaking raw SQL errors', () => {
    expect(mapRpcError('relation "secret_table" does not exist')).toEqual({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    });
  });
});
