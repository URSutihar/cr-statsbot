// Rate limiting with two tiers per caller plus a global daily budget:
//  1. Upstash Redis sliding window  — durable, works across serverless instances (required for real prod)
//  2. In-memory fallback            — per-instance only; on serverless this is nearly no limit
//     (each lambda instance has its own counter), so we warn loudly in production.
//
// Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN to enable tier 1.
//
// Tiers: "standard" (host-paid LLM calls), "relaxed" (BYO-key chat + chat persistence —
// still limited because these consume the host's CR API + Redis quota, just less strictly).
const WINDOW_MS = 60_000; // 1 minute
const LIMITS = { standard: 10, relaxed: 30 } as const;
export type Tier = keyof typeof LIMITS;

// Global daily cap on host-paid LLM requests across ALL users — a circuit breaker so a
// botnet / many-IP flood can't drain the host's Groq quota. BYO-key requests don't count.
const GLOBAL_DAILY_LIMIT = Number(process.env.GLOBAL_DAILY_LIMIT || 2000);

type Result = { ok: boolean; remaining: number };

let upstash: { limiters: Record<Tier, any>; redis: any } | null = null;
let upstashFailed = false;

async function getUpstash() {
  if (upstash) return upstash;
  if (upstashFailed) return null;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    if (process.env.NODE_ENV === "production" && !upstashFailed) {
      console.warn(
        "ratelimit: UPSTASH_REDIS_REST_URL/TOKEN not set — falling back to per-instance in-memory " +
          "limits, which are ineffective on serverless. Configure Upstash for production."
      );
    }
    upstashFailed = true;
    return null;
  }
  try {
    const { Ratelimit } = await import("@upstash/ratelimit");
    const { Redis } = await import("@upstash/redis");
    const redis = new Redis({ url, token });
    upstash = {
      redis,
      limiters: {
        standard: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(LIMITS.standard, "60 s"), prefix: "cr-chatbot" }),
        relaxed: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(LIMITS.relaxed, "60 s"), prefix: "cr-chatbot-relaxed" }),
      },
    };
    return upstash;
  } catch {
    upstashFailed = true;
    return null; // package not installed — fall back
  }
}

// In-memory sliding window (per tier).
const hits: Record<Tier, Map<string, number[]>> = { standard: new Map(), relaxed: new Map() };
function memoryLimit(ip: string, tier: Tier): Result {
  const now = Date.now();
  const map = hits[tier];
  const max = LIMITS[tier];
  const arr = (map.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= max) {
    map.set(ip, arr);
    return { ok: false, remaining: 0 };
  }
  arr.push(now);
  map.set(ip, arr);
  // opportunistic cleanup so the map can't grow unbounded
  if (map.size > 5000) for (const [k, v] of map) if (v.every((t) => now - t > WINDOW_MS)) map.delete(k);
  return { ok: true, remaining: max - arr.length };
}

export async function checkRateLimit(ip: string, tier: Tier = "standard"): Promise<Result> {
  const up = await getUpstash();
  if (up) {
    const r = await up.limiters[tier].limit(ip);
    return { ok: r.success, remaining: r.remaining };
  }
  return memoryLimit(ip, tier);
}

// --- Global daily budget (host-paid LLM requests only) ---
let memDay = "";
let memDayCount = 0;

export async function checkGlobalBudget(): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const up = await getUpstash();
  if (up) {
    const key = `cr-chatbot:budget:${day}`;
    const n = (await up.redis.incr(key)) as number;
    if (n === 1) await up.redis.expire(key, 60 * 60 * 25);
    return n <= GLOBAL_DAILY_LIMIT;
  }
  if (memDay !== day) {
    memDay = day;
    memDayCount = 0;
  }
  return ++memDayCount <= GLOBAL_DAILY_LIMIT;
}
