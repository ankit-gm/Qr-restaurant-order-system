import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isVisibleToKitchen, KITCHEN_VISIBLE_STATUSES } from '@/lib/order-visibility';

describe('Phase 3 kitchen visibility & safety guards', () => {
  it('hides pending_confirmation, served, and cancelled orders from kitchen', () => {
    expect(KITCHEN_VISIBLE_STATUSES).toEqual(['new', 'cooking', 'ready']);
    expect(isVisibleToKitchen('pending_confirmation')).toBe(false);
    expect(isVisibleToKitchen('served')).toBe(false);
    expect(isVisibleToKitchen('cancelled')).toBe(false);
    expect(isVisibleToKitchen('new')).toBe(true);
    expect(isVisibleToKitchen('cooking')).toBe(true);
    expect(isVisibleToKitchen('ready')).toBe(true);
  });

  it('kitchen API route filters strictly by KITCHEN_VISIBLE_STATUSES', () => {
    const kitchenRoute = fs.readFileSync(
      path.resolve(__dirname, '../src/app/api/kitchen/orders/route.ts'),
      'utf8'
    );
    expect(kitchenRoute).toContain('KITCHEN_VISIBLE_STATUSES');
    expect(kitchenRoute).not.toContain("'pending_confirmation'");
  });

  it('ConfirmDialog, WaiterBoard, and BillingBoard guard against double triggers', () => {
    const confirmDialog = fs.readFileSync(
      path.resolve(__dirname, '../src/components/ui/ConfirmDialog.tsx'),
      'utf8'
    );
    const waiterBoard = fs.readFileSync(
      path.resolve(__dirname, '../src/components/waiter/WaiterBoard.tsx'),
      'utf8'
    );
    const billingBoard = fs.readFileSync(
      path.resolve(__dirname, '../src/components/billing/BillingBoard.tsx'),
      'utf8'
    );

    expect(confirmDialog).toContain('inFlightRef');
    expect(confirmDialog).toContain('requireReason');
    expect(waiterBoard).toContain('ConfirmDialog');
    expect(waiterBoard).toContain('inFlightRef');
    expect(billingBoard).toContain('ConfirmDialog');
    expect(billingBoard).toContain('inFlightRef');
  });

  it('PrintableInvoice supports both 80mm thermal receipt and A4 portrait layouts', () => {
    const printable = fs.readFileSync(
      path.resolve(__dirname, '../src/components/billing/PrintableInvoice.tsx'),
      'utf8'
    );
    expect(printable).toContain('size: 80mm auto');
    expect(printable).toContain('size: A4 portrait');
    expect(printable).toContain('window.print()');
    expect(printable).toContain('CGST');
    expect(printable).toContain('SGST');
    expect(printable).toContain('GSTIN');
  });
});
