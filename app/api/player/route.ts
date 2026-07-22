import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/ratelimit";
import { fetchPlayer, ClashError } from "@/lib/clashapi";

export const runtime = "nodejs";
export const maxDuration = 15;

function getIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(getIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many lookups. Wait a minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const tag = (body as { tag?: unknown })?.tag;
  if (typeof tag !== "string" || tag.length > 20) {
    return NextResponse.json({ error: "Missing or invalid tag." }, { status: 400 });
  }

  try {
    const profile = await fetchPlayer(tag);
    return NextResponse.json({ profile });
  } catch (e) {
    if (e instanceof ClashError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    console.error("player route error");
    return NextResponse.json({ error: "Lookup failed. Try again." }, { status: 500 });
  }
}
