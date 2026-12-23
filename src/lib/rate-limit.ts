export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

interface BucketEntry {
  timestamps: number[];
}

/**
 * In-memory sliding window rate limiter suitable for local dev and single-instance
 * deployments. For multi-instance / serverless production, swap in a Redis/Upstash
 * implementation adhering to the same RateLimiter interface.
 */
export class InMemorySlidingWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private lastCleanupAt = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now()
  ) {
    if (limit <= 0 || windowMs <= 0) {
      throw new Error('limit and windowMs must be positive numbers');
    }
  }

  check(key: string): RateLimitResult {
    const currentTime = this.now();
    const windowStart = currentTime - this.windowMs;

    this.maybePrune(windowStart, currentTime);

    const existing = this.buckets.get(key);
    const active = existing
      ? existing.timestamps.filter((ts) => ts > windowStart)
      : [];

    if (active.length >= this.limit) {
      this.buckets.set(key, { timestamps: active });
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        resetAtMs: active[0] + this.windowMs,
      };
    }

    active.push(currentTime);
    this.buckets.set(key, { timestamps: active });

    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - active.length),
      resetAtMs: active[0] + this.windowMs,
    };
  }

  private maybePrune(windowStart: number, currentTime: number) {
    if (currentTime - this.lastCleanupAt < this.windowMs) return;
    this.lastCleanupAt = currentTime;

    for (const [key, entry] of this.buckets.entries()) {
      const kept = entry.timestamps.filter((ts) => ts > windowStart);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, { timestamps: kept });
      }
    }
  }
}

export function buildCustomerRateLimitKey(ip: string, qrToken: string, action: string): string {
  const safeIp = ip.trim() || 'unknown';
  return `customer:${action}:${safeIp}:${qrToken}`;
}
