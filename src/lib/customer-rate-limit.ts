import 'server-only';
import { NextResponse } from 'next/server';
import {
  buildCustomerRateLimitKey,
  InMemorySlidingWindowRateLimiter,
  type RateLimitResult,
} from '@/lib/rate-limit';

export const customerMenuLimiter = new InMemorySlidingWindowRateLimiter(
  60,
  60_000
);
export const customerStatusLimiter = new InMemorySlidingWindowRateLimiter(
  90,
  60_000
);
export const customerOrderLimiter = new InMemorySlidingWindowRateLimiter(
  12,
  60_000
);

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

export function checkCustomerRateLimit(
  request: Request,
  qrToken: string,
  action: 'menu' | 'status' | 'order'
): RateLimitResult {
  const key = buildCustomerRateLimitKey(getClientIp(request), qrToken, action);
  if (action === 'menu') return customerMenuLimiter.check(key);
  if (action === 'status') return customerStatusLimiter.check(key);
  return customerOrderLimiter.check(key);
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
