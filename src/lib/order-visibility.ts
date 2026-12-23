import type { OrderStatus } from '@/lib/validation';

/**
 * Explicit allow-list of order statuses visible on the kitchen screen.
 * `pending_confirmation` is intentionally excluded until a waiter confirms the table.
 */
export const KITCHEN_VISIBLE_STATUSES: readonly OrderStatus[] = [
  'new',
  'cooking',
  'ready',
] as const;

export function isVisibleToKitchen(status: OrderStatus): boolean {
  return KITCHEN_VISIBLE_STATUSES.includes(status);
}
