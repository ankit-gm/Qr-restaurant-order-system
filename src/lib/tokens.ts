import crypto from 'node:crypto';

/**
 * Generates a cryptographically random URL-safe table QR token (24 random bytes -> 32 chars).
 * Never derived from the table number or UUID.
 */
export function generateQrToken(byteLength = 24): string {
  if (!Number.isInteger(byteLength) || byteLength < 18) {
    throw new Error('byteLength must be an integer >= 18');
  }
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Constant-time string comparison for webhook signatures and secrets.
 */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
