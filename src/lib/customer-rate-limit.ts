import 'server-only';
import { NextResponse } from 'next/server';
import {
  buildCustomerRateLimitKey,
  InMemorySlidingWindowRateLimiter,
  UpstashRedisRateLimiter,
  type AsyncRateLimiter,
  type RateLimitResult,
} from '@/lib/rate-limit';

export type CustomerRateLimitAction =
  | 'menu'
  | 'status'
  | 'order'
  | 'payment';

const LIMITS: Record<CustomerRateLimitAction, { limit: number; windowMs: number }> = {
  menu: { limit: 60, windowMs: 60_000 },
  status: { limit: 90, windowMs: 60_000 },
  order: { limit: 12, windowMs: 60_000 },
  payment: { limit: 15, windowMs: 60_000 },
};

const fallbackLimiters: Record<CustomerRateLimitAction, InMemorySlidingWindowRateLimiter> = {
  menu: new InMemorySlidingWindowRateLimiter(LIMITS.menu.limit, LIMITS.menu.windowMs),
  status: new InMemorySlidingWindowRateLimiter(LIMITS.status.limit, LIMITS.status.windowMs),
  order: new InMemorySlidingWindowRateLimiter(LIMITS.order.limit, LIMITS.order.windowMs),
  payment: new InMemorySlidingWindowRateLimiter(LIMITS.payment.limit, LIMITS.payment.windowMs),
};

let warnedMissingSharedStore = false;

function getSharedLimiter(action: CustomerRateLimitAction): AsyncRateLimiter | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    if (process.env.NODE_ENV === 'production' && !warnedMissingSharedStore) {
      warnedMissingSharedStore = true;
      console.warn(
        '[rate-limit] UPSTASH_REDIS_REST_URL/TOKEN not set in production. Falling back to per-instance memory limiter — configure Upstash Redis for shared limits across serverless instances.'
      );
    }
    return null;
  }
  const cfg = LIMITS[action];
  return new UpstashRedisRateLimiter(url, token, cfg.limit, cfg.windowMs);
}

export function isServiceRoleEnvConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function checkCustomerRateLimit(
  request: Request,
  qrToken: string,
  action: CustomerRateLimitAction
): Promise<RateLimitResult> {
  const key = buildCustomerRateLimitKey(getClientIp(request), qrToken, action);
  const shared = getSharedLimiter(action);
  if (shared) {
    try {
      return await shared.check(key);
    } catch (err) {
      console.error('[rate-limit] Shared Redis limiter failed, failing closed or falling back:', err);
      // Fail-open to local instance limiter rather than blocking legitimate dining guests.
      return fallbackLimiters[action].check(key);
    }
  }
  return fallbackLimiters[action].check(key);
}

export function rateLimitExceededResponse(result: RateLimitResult): NextResponse {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((result.resetAtMs - Date.now()) / 1000)
  );
  return NextResponse.json(
    { error: 'Too many requests. Please wait a moment and try again.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSeconds),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': '0',
      },
    }
  );
}
