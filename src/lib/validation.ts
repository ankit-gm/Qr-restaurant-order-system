import { z } from 'zod';

export const STAFF_ROLES = ['admin', 'kitchen', 'waiter', 'billing'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ORDER_STATUSES = [
  'pending_confirmation',
  'new',
  'cooking',
  'ready',
  'served',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const TABLE_SESSION_STATUSES = ['open', 'billing', 'closed'] as const;
export type TableSessionStatus = (typeof TABLE_SESSION_STATUSES)[number];

export const PAYMENT_METHODS = ['cash', 'online'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'failed',
  'refund_required',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Standard 15-character Indian GSTIN format. */
export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/,
    'Enter a valid 15-character GSTIN'
  );

/** Restricted to 1-4 uppercase alphanumeric characters so PREFIX/YY-YY/NNNNN <= 16 chars. */
export const invoicePrefixSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9]{1,4}$/,
    'Invoice prefix must be 1 to 4 uppercase letters or digits'
  );

export const gstRateSchema = z
  .number()
  .min(0, 'GST rate cannot be negative')
  .max(28, 'GST rate cannot exceed 28%')
  .refine(
    (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9,
    'GST rate supports at most 2 decimal places'
  );

export const qrTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{24,64}$/, 'Invalid table QR token');

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key is too short')
  .max(128, 'Idempotency key is too long')
  .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key format');

export const placeOrderItemSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
  note: z.string().trim().max(250).optional().default(''),
});

export const placeCustomerOrderSchema = z.object({
  qrToken: qrTokenSchema,
  idempotencyKey: idempotencyKeySchema,
  customerNote: z.string().trim().max(500).optional().default(''),
  items: z.array(placeOrderItemSchema).min(1, 'Cart cannot be empty').max(50),
});

export const reasonSchema = z
  .string()
  .trim()
  .min(3, 'Please provide a brief reason')
  .max(500, 'Reason is too long');

export const cancelOrderSchema = z.object({
  orderId: z.string().uuid(),
  reason: reasonSchema,
});

export const rejectSessionSchema = z.object({
  sessionId: z.string().uuid(),
  reason: reasonSchema,
});

export const advanceOrderStatusSchema = z.object({
  orderId: z.string().uuid(),
  targetStatus: z.enum(['cooking', 'ready', 'served']),
});

export function isValidOrderTransition(
  current: OrderStatus,
  target: OrderStatus,
  role: StaffRole
): boolean {
  if (current === 'new' && target === 'cooking') {
    return role === 'kitchen' || role === 'admin';
  }
  if (current === 'cooking' && target === 'ready') {
    return role === 'kitchen' || role === 'admin';
  }
  if (current === 'ready' && target === 'served') {
    return role === 'waiter' || role === 'admin';
  }
  return false;
}
