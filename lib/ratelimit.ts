// Rate limiting with two tiers:
//  1. Upstash Redis sliding window  — durable, works across serverless instances (recommended for prod)
//  2. In-memory fallback            — per-instance only, fine for a demo / low traffic
//
// Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN to enable tier 1.
const WINDOW_MS = 60_000; // 1 minute
const MAX_REQ = 10; // requests per window per IP

type Result = { ok: boolean; remaining: number };

let upstashLimiter: { limit: (id: string) => Promise<{ success: boolean; remaining: number }> } | null =
  null;

async function getUpstash() {
  if (upstashLimiter !== null) return upstashLimiter;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const { Ratelimit } = await import("@upstash/ratelimit");
    const { Redis } = await import("@upstash/redis");
    const redis = new Redis({ url, token });
    upstashLimiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(MAX_REQ, "60 s"),
      prefix: "cr-chatbot",
    });
    return upstashLimiter;
  } catch {
    return null; // package not installed — fall back
  }
}

// In-memory sliding window.
const hits = new Map<string, number[]>();
function memoryLimit(ip: string): Result {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= MAX_REQ) {
    hits.set(ip, arr);
    return { ok: false, remaining: 0 };
  }
  arr.push(now);
  hits.set(ip, arr);
  // opportunistic cleanup so the map can't grow unbounded
  if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t > WINDOW_MS)) hits.delete(k);
  return { ok: true, remaining: MAX_REQ - arr.length };
}

export async function checkRateLimit(ip: string): Promise<Result> {
  const up = await getUpstash();
  if (up) {
    const r = await up.limit(ip);
    return { ok: r.success, remaining: r.remaining };
  }
  return memoryLimit(ip);
}
