import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { safeEqual } from '@/lib/tokens';

/**
 * Explicitly enforces Razorpay TEST MODE ONLY.
 * Refuses live keys (`rzp_live_...`) so real charges can never occur accidentally.
 */
export function assertRazorpayTestKey(keyId: string): void {
  if (!keyId || !keyId.startsWith('rzp_test_')) {
    throw new Error(
      'Only Razorpay TEST MODE keys (starting with rzp_test_) are permitted.'
    );
  }
}

export function isRazorpayTestConfigured(): boolean {
  const keyId = process.env.RAZORPAY_KEY_ID ?? '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? '';
  return keyId.startsWith('rzp_test_') && keySecret.length > 0;
}

export function isRazorpayWebhookConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_WEBHOOK_SECRET &&
      process.env.RAZORPAY_WEBHOOK_SECRET.length > 0
  );
}

export function createRazorpayTestClient(): {
  client: Razorpay;
  keyId: string;
} {
  const keyId = process.env.RAZORPAY_KEY_ID ?? '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? '';
  assertRazorpayTestKey(keyId);
  if (!keySecret) {
    throw new Error('RAZORPAY_KEY_SECRET is not configured.');
  }

  return {
    client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
    keyId,
  };
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody, 'utf8')
    .digest('hex');
  return safeEqual(expected, signatureHeader.trim());
}

export function verifyRazorpayCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string | null | undefined,
  keySecret: string
): boolean {
  if (!signature || !keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`, 'utf8')
    .digest('hex');
  return safeEqual(expected, signature.trim());
}
