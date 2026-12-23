import { describe, expect, it } from 'vitest';
import {
  buildCustomerRateLimitKey,
  InMemorySlidingWindowRateLimiter,
} from '@/lib/rate-limit';
import { generateQrToken, safeEqual } from '@/lib/tokens';
import {
  cancelOrderSchema,
  gstinSchema,
  invoicePrefixSchema,
  isValidOrderTransition,
  placeCustomerOrderSchema,
} from '@/lib/validation';

describe('validation schemas', () => {
  it('validates GSTIN format', () => {
    expect(gstinSchema.parse('29abcde1234f1z5')).toBe('29ABCDE1234F1Z5');
    expect(gstinSchema.safeParse('INVALID-GSTIN').success).toBe(false);
  });

  it('restricts invoice prefix to 1-4 uppercase alphanumeric characters', () => {
    expect(invoicePrefixSchema.parse('srk')).toBe('SRK');
    expect(invoicePrefixSchema.safeParse('SPICE').success).toBe(false);
    expect(invoicePrefixSchema.safeParse('SR-1').success).toBe(false);
  });

  it('requires a reason to cancel an order', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(cancelOrderSchema.safeParse({ orderId: id, reason: '  ' }).success).toBe(false);
    expect(
      cancelOrderSchema.safeParse({ orderId: id, reason: 'Item sold out' }).success
    ).toBe(true);
  });

  it('requires idempotency key and non-empty items for customer orders', () => {
    const valid = placeCustomerOrderSchema.safeParse({
      qrToken: generateQrToken(),
      idempotencyKey: 'idem-key-123456',
      items: [
        {
          menuItemId: '11111111-1111-4111-8111-111111111111',
          quantity: 2,
          note: 'Less spicy',
        },
      ],
    });
    expect(valid.success).toBe(true);

    const missingKey = placeCustomerOrderSchema.safeParse({
      qrToken: generateQrToken(),
      items: [
        { menuItemId: '11111111-1111-4111-8111-111111111111', quantity: 1 },
      ],
    });
    expect(missingKey.success).toBe(false);
  });

  it('enforces order transition role matrix', () => {
    expect(isValidOrderTransition('new', 'cooking', 'kitchen')).toBe(true);
    expect(isValidOrderTransition('cooking', 'ready', 'kitchen')).toBe(true);
    expect(isValidOrderTransition('ready', 'served', 'kitchen')).toBe(false);
    expect(isValidOrderTransition('new', 'cooking', 'waiter')).toBe(false);
    expect(isValidOrderTransition('ready', 'served', 'waiter')).toBe(true);
    expect(isValidOrderTransition('new', 'ready', 'admin')).toBe(false);
    expect(isValidOrderTransition('ready', 'served', 'billing')).toBe(false);
  });
});

describe('rate limiter & tokens', () => {
  it('enforces sliding window limits and resets after window expires', () => {
    let now = 1000;
    const limiter = new InMemorySlidingWindowRateLimiter(2, 5000, () => now);
    const key = buildCustomerRateLimitKey('127.0.0.1', 'tok_abc', 'order');

    expect(limiter.check(key).allowed).toBe(true);
    now = 2000;
    expect(limiter.check(key).allowed).toBe(true);
    now = 3000;
    const blocked = limiter.check(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);

    // After first request exits window (1000 + 5000 = 6000)
    now = 6001;
    expect(limiter.check(key).allowed).toBe(true);
  });

  it('generates unique URL-safe QR tokens and compares safely', () => {
    const t1 = generateQrToken();
    const t2 = generateQrToken();
    expect(t1).not.toBe(t2);
    expect(t1).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(safeEqual(t1, t1)).toBe(true);
    expect(safeEqual(t1, t2)).toBe(false);
    expect(safeEqual('short', 'longer')).toBe(false);
  });
});
