export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

export interface AsyncRateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

interface BucketEntry {
  timestamps: number[];
}

/**
 * In-memory sliding window rate limiter for local development and single-process runs.
 * In multi-instance production (e.g. Vercel serverless), use UpstashRedisRateLimiter.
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

/**
 * Shared production rate limiter backed by Upstash Redis REST API.
 * Uses a fixed-window atomic INCR + PEXPIRE pipeline over HTTPS so limits are
 * enforced consistently across all serverless / edge instances without extra SDKs.
 */
export class UpstashRedisRateLimiter implements AsyncRateLimiter {
  private readonly restUrl: string;

  constructor(
    restUrl: string,
    private readonly restToken: string,
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = () => Date.now()
  ) {
    this.restUrl = restUrl.replace(/\/+$/, '');
    if (limit <= 0 || windowMs <= 0) {
      throw new Error('limit and windowMs must be positive numbers');
    }
  }

  async check(key: string): Promise<RateLimitResult> {
    const currentTime = this.now();
    const bucket = Math.floor(currentTime / this.windowMs);
    const resetAtMs = (bucket + 1) * this.windowMs;
    const redisKey = `rl:${key}:${bucket}`;

    const response = await this.fetchImpl(`${this.restUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.restToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PEXPIRE', redisKey, String(this.windowMs + 1000)],
      ]),
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`Upstash rate limit request failed with status ${response.status}`);
    }

    const results = (await response.json()) as Array<{ result?: number; error?: string }>;
    const count = Number(results[0]?.result ?? 0);
    if (!Number.isFinite(count) || count <= 0) {
      throw new Error('Unexpected Upstash rate limit response');
    }

    return {
      allowed: count <= this.limit,
      limit: this.limit,
      remaining: Math.max(0, this.limit - count),
      resetAtMs,
    };
  }
}

export function buildCustomerRateLimitKey(ip: string, qrToken: string, action: string): string {
  const safeIp = ip.trim() || 'unknown';
  return `customer:${action}:${safeIp}:${qrToken}`;
}
