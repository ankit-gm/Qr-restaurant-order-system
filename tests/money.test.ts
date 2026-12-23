import { describe, expect, it } from 'vitest';
import {
  calculateGstBreakdown,
  formatINR,
  formatInvoiceNumber,
  getIndianFinancialYear,
  MAX_INVOICE_NUMBER_LENGTH,
  rupeesToPaise,
} from '@/lib/money';

describe('formatINR & rupeesToPaise', () => {
  it('formats whole rupee and paise amounts in en-IN', () => {
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(24900)).toBe('₹249');
    expect(formatINR(24900, { showDecimals: true })).toBe('₹249.00');
    expect(formatINR(24950)).toBe('₹249.50');
    expect(formatINR(123456789)).toBe('₹12,34,567.89');
  });

  it('rejects non-integer paise', () => {
    expect(() => formatINR(10.5)).toThrow();
  });

  it('converts rupees to exact integer paise', () => {
    expect(rupeesToPaise(199.99)).toBe(19999);
    expect(rupeesToPaise(1.005)).toBe(101);
    expect(() => rupeesToPaise(-1)).toThrow();
  });
});

describe('calculateGstBreakdown (CGST and SGST calculated separately)', () => {
  it('splits 5% GST evenly into 2.5% CGST and 2.5% SGST', () => {
    const res = calculateGstBreakdown(10000, 5);
    expect(res).toEqual({
      subtotalPaise: 10000,
      gstRatePercent: 5,
      cgstRatePercent: 2.5,
      sgstRatePercent: 2.5,
      cgstPaise: 250,
      sgstPaise: 250,
      gstPaise: 500,
      totalPaise: 10500,
    });
  });

  it('rounds each half identically on odd paise and sums them', () => {
    // 101 * 2.5% = 2.525 -> rounds half-up to 3 paise each -> total GST 6 paise
    const case101 = calculateGstBreakdown(101, 5);
    expect(case101.cgstPaise).toBe(3);
    expect(case101.sgstPaise).toBe(3);
    expect(case101.gstPaise).toBe(6);
    expect(case101.totalPaise).toBe(107);

    // 20 * 2.5% = 0.5 exact half -> rounds half-up to 1 paise each -> total GST 2 paise
    const case20 = calculateGstBreakdown(20, 5);
    expect(case20.cgstPaise).toBe(1);
    expect(case20.sgstPaise).toBe(1);
    expect(case20.gstPaise).toBe(2);
    expect(case20.totalPaise).toBe(22);

    // 1999 * 2.5% = 49.975 -> 50 paise each -> total GST 100 paise
    const case1999 = calculateGstBreakdown(1999, 5);
    expect(case1999.cgstPaise).toBe(50);
    expect(case1999.sgstPaise).toBe(50);
    expect(case1999.gstPaise).toBe(100);
    expect(case1999.totalPaise).toBe(2099);
  });

  it('handles 0%, 12%, 18%, 28%, and 0.25% rates with CGST === SGST', () => {
    for (const rate of [0, 0.25, 5, 12, 18, 28]) {
      for (const subtotal of [0, 1, 99, 101, 14950, 99999]) {
        const res = calculateGstBreakdown(subtotal, rate);
        expect(res.cgstPaise).toBe(res.sgstPaise);
        expect(res.gstPaise).toBe(res.cgstPaise + res.sgstPaise);
        expect(res.totalPaise).toBe(subtotal + res.gstPaise);
      }
    }
  });

  it('rejects out-of-range GST rates or invalid subtotals', () => {
    expect(() => calculateGstBreakdown(-10, 5)).toThrow();
    expect(() => calculateGstBreakdown(100, 29)).toThrow();
    expect(() => calculateGstBreakdown(100, 5.125)).toThrow();
  });
});

describe('getIndianFinancialYear & formatInvoiceNumber', () => {
  it('switches financial year at midnight IST on April 1', () => {
    // 2027-03-31 23:59 IST -> still FY 26-27
    expect(getIndianFinancialYear(new Date('2027-03-31T18:29:00Z'))).toBe('26-27');
    // 2027-04-01 00:00 IST -> starts FY 27-28
    expect(getIndianFinancialYear(new Date('2027-03-31T18:30:00Z'))).toBe('27-28');
    // December 2026 -> FY 26-27
    expect(getIndianFinancialYear(new Date('2026-12-23T11:30:00Z'))).toBe('26-27');
  });

  it('formats standard SRK invoice within 16 characters', () => {
    const inv = formatInvoiceNumber('SRK', '26-27', 1);
    expect(inv).toBe('SRK/26-27/00001');
    expect(inv.length).toBe(15);
    expect(inv.length).toBeLessThanOrEqual(MAX_INVOICE_NUMBER_LENGTH);
  });

  it('keeps the longest valid invoice number at exactly 16 characters', () => {
    const longest = formatInvoiceNumber('AAAA', '99-00', 99999);
    expect(longest).toBe('AAAA/99-00/99999');
    expect(longest.length).toBe(16);
  });

  it('rejects prefixes over 4 chars, lowercase prefixes, and sequence overflow', () => {
    expect(() => formatInvoiceNumber('SPICE', '26-27', 1)).toThrow();
    expect(() => formatInvoiceNumber('srk', '26-27', 1)).toThrow();
    expect(() => formatInvoiceNumber('', '26-27', 1)).toThrow();
    expect(() => formatInvoiceNumber('SRK', '2026-27', 1)).toThrow();
    expect(() => formatInvoiceNumber('SRK', '26-27', 0)).toThrow();
    expect(() => formatInvoiceNumber('SRK', '26-27', 100000)).toThrow();
  });
});
