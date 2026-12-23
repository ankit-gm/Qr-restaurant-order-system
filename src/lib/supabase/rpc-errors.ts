export interface MappedRpcError {
  status: number;
  code: string;
  message: string;
}

const ERROR_MAP: Array<{ prefix: string; status: number; message: string }> = [
  { prefix: 'INVALID_QR_TOKEN', status: 404, message: 'This table QR code is invalid or inactive.' },
  { prefix: 'RESTAURANT_INACTIVE', status: 403, message: 'This restaurant is currently not accepting orders.' },
  { prefix: 'BILLING_IN_PROGRESS', status: 409, message: 'Billing has started for this table. Please ask staff to reopen if you want to order more.' },
  { prefix: 'EMPTY_CART', status: 400, message: 'Your cart is empty.' },
  { prefix: 'TOO_MANY_ITEMS', status: 400, message: 'Maximum 50 items per order.' },
  { prefix: 'INVALID_QUANTITY', status: 400, message: 'Each item quantity must be between 1 and 50.' },
  { prefix: 'MENU_ITEM_NOT_FOUND', status: 404, message: 'One or more menu items were not found.' },
  { prefix: 'ITEM_UNAVAILABLE', status: 409, message: 'One or more selected items are currently unavailable.' },
  { prefix: 'UNAUTHORIZED', status: 401, message: 'Please sign in to continue.' },
  { prefix: 'FORBIDDEN', status: 403, message: 'Your role is not permitted to perform this action.' },
  { prefix: 'ORDER_NOT_FOUND', status: 404, message: 'Order not found.' },
  { prefix: 'SESSION_NOT_FOUND', status: 404, message: 'Table session not found.' },
  { prefix: 'INVALID_TRANSITION', status: 409, message: 'That order status change is not allowed.' },
  { prefix: 'SESSION_LOCKED', status: 409, message: 'Reopen billing before modifying orders.' },
  { prefix: 'CANNOT_CANCEL_SERVED', status: 409, message: 'Served orders cannot be cancelled.' },
  { prefix: 'ALREADY_CANCELLED', status: 409, message: 'This order is already cancelled.' },
  { prefix: 'INVALID_REASON', status: 400, message: 'Please provide a brief reason (3–500 characters).' },
  { prefix: 'UNSERVED_ORDERS', status: 409, message: 'All orders must be served or cancelled before billing.' },
  { prefix: 'NO_BILLABLE_ORDERS', status: 409, message: 'There are no served orders to bill.' },
  { prefix: 'SESSION_CLOSED', status: 409, message: 'This table visit is already closed.' },
  { prefix: 'NOT_IN_BILLING', status: 409, message: 'This table is not currently locked for billing.' },
  { prefix: 'ALREADY_PAID', status: 409, message: 'This table session has already been paid.' },
  { prefix: 'AMOUNT_MISMATCH', status: 400, message: 'Payment amount does not match the server bill total.' },
  { prefix: 'CURRENCY_MISMATCH', status: 400, message: 'Payment currency must be INR.' },
  { prefix: 'LAST_ADMIN_PROTECTED', status: 409, message: 'Cannot deactivate, demote, or delete the last active admin.' },
];

export function mapRpcError(rawMessage: string | null | undefined): MappedRpcError {
  const message = rawMessage ?? '';
  for (const entry of ERROR_MAP) {
    if (message.includes(entry.prefix)) {
      return {
        status: entry.status,
        code: entry.prefix,
        message: entry.prefix === 'ITEM_UNAVAILABLE'
          ? message.replace(/^.*ITEM_UNAVAILABLE:\s*/, '')
          : entry.message,
      };
    }
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong. Please try again.',
  };
}
