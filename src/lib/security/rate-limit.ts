interface BucketEntry {
  timestamps: number[];
}

const globalForRateLimit = globalThis as unknown as {
  __lfRateLimits?: Map<string, BucketEntry>;
};

const buckets = (globalForRateLimit.__lfRateLimits ??= new Map<string, BucketEntry>());

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; resetAtMs: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entry = buckets.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    buckets.set(key, entry);
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: oldest + windowMs,
    };
  }

  entry.timestamps.push(now);
  buckets.set(key, entry);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.timestamps.length),
    resetAtMs: now + windowMs,
  };
}
