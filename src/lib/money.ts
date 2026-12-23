export interface GstBreakdown {
  subtotalPaise: number;
  gstRatePercent: number;
  cgstRatePercent: number;
  sgstRatePercent: number;
  cgstPaise: number;
  sgstPaise: number;
  gstPaise: number;
  totalPaise: number;
}

const INVOICE_PREFIX_RE = /^[A-Z0-9]{1,4}$/;
const FY_SHORT_RE = /^\d{2}-\d{2}$/;
export const MAX_INVOICE_NUMBER_LENGTH = 16;
export const MAX_INVOICE_SEQUENCE = 99999;

/**
 * Formats integer paise as Indian Rupees (e.g. 24900 -> "₹249.00").
 */
export function formatINR(paise: number, options?: { showDecimals?: boolean }): string {
  if (!Number.isInteger(paise)) {
    throw new Error('Amount in paise must be an integer');
  }
  const rupees = paise / 100;
  const showDecimals = options?.showDecimals ?? paise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Safely converts a decimal rupee input (e.g. 199.5) to integer paise.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new Error('Rupee amount must be a non-negative finite number');
  }
  return Math.round((rupees + Number.EPSILON) * 100);
}

/**
 * Calculates CGST and SGST separately at half the GST rate each using identical
 * half-up rounding in exact integer arithmetic (matching PostgreSQL ROUND(numeric)),
 * then sums them to produce total GST so CGST and SGST always match exactly.
 */
export function calculateGstBreakdown(
  subtotalPaise: number,
  gstRatePercent: number
): GstBreakdown {
  if (!Number.isSafeInteger(subtotalPaise) || subtotalPaise < 0) {
    throw new Error('subtotalPaise must be a non-negative integer');
  }
  if (!Number.isFinite(gstRatePercent) || gstRatePercent < 0 || gstRatePercent > 28) {
    throw new Error('gstRatePercent must be between 0 and 28');
  }

  // Exact representation for rates with up to 2 decimal places (e.g. 5.00 -> 500).
  const rateHundredths = Math.round(gstRatePercent * 100);
  if (Math.abs(gstRatePercent * 100 - rateHundredths) > 1e-9) {
    throw new Error('gstRatePercent supports at most 2 decimal places');
  }

  // Each component rate = gstRatePercent / 2 = rateHundredths / 200 percent.
  // Tax in paise = subtotalPaise * (rateHundredths / 200) / 100
  //              = (subtotalPaise * rateHundredths) / 20000
  const numerator = BigInt(subtotalPaise) * BigInt(rateHundredths);
  const denominator = BigInt(20000);
  const roundHalfUp = Number((numerator + denominator / BigInt(2)) / denominator);

  const cgstRatePercent = rateHundredths / 200;
  const sgstRatePercent = rateHundredths / 200;
  const cgstPaise = roundHalfUp;
  const sgstPaise = roundHalfUp;
  const gstPaise = cgstPaise + sgstPaise;
  const totalPaise = subtotalPaise + gstPaise;

  return {
    subtotalPaise,
    gstRatePercent: rateHundredths / 100,
    cgstRatePercent,
    sgstRatePercent,
    cgstPaise,
    sgstPaise,
    gstPaise,
    totalPaise,
  };
}

/**
 * Returns Indian financial year in short YY-YY format using Asia/Kolkata timezone
 * (April 1 to March 31). Example: Dec 2026 -> "26-27", Feb 2027 -> "26-27".
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);

  const startYear = month >= 4 ? year : year - 1;
  const endYear = (startYear + 1) % 100;
  const startShort = String(startYear % 100).padStart(2, '0');
  const endShort = String(endYear).padStart(2, '0');
  return `${startShort}-${endShort}`;
}

/**
 * Formats a GST-compliant sequential invoice number guaranteed to be <= 16 chars.
 * Example: ("SRK", "26-27", 1) -> "SRK/26-27/00001" (15 chars)
 * Longest valid case: ("AAAA", "99-00", 99999) -> "AAAA/99-00/99999" (16 chars)
 */
export function formatInvoiceNumber(
  prefix: string,
  fyShort: string,
  sequenceNumber: number
): string {
  if (!INVOICE_PREFIX_RE.test(prefix)) {
    throw new Error('Invoice prefix must be 1 to 4 uppercase alphanumeric characters');
  }
  if (!FY_SHORT_RE.test(fyShort)) {
    throw new Error('Financial year must be in YY-YY format');
  }
  if (
    !Number.isInteger(sequenceNumber) ||
    sequenceNumber < 1 ||
    sequenceNumber > MAX_INVOICE_SEQUENCE
  ) {
    throw new Error(`Invoice sequence must be between 1 and ${MAX_INVOICE_SEQUENCE}`);
  }

  const padded = String(sequenceNumber).padStart(5, '0');
  const invoiceNumber = `${prefix}/${fyShort}/${padded}`;

  if (invoiceNumber.length > MAX_INVOICE_NUMBER_LENGTH) {
    throw new Error(`Invoice number exceeds ${MAX_INVOICE_NUMBER_LENGTH} characters`);
  }
  return invoiceNumber;
}
