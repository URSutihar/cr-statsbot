import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { checkRateLimit } from "@/lib/ratelimit";
import { listChats, saveChat, deleteAllChats, type Chat, type ChatMsg } from "@/lib/store";

export const runtime = "nodejs";

function uid(session: unknown): string | null {
  const u = (session as { user?: { id?: string } })?.user;
  return u?.id ?? null;
}

function getIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

// GET /api/chats — list the signed-in user's saved chats (metadata only).
export async function GET() {
  const id = uid(await auth());
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  return NextResponse.json({ chats: await listChats(id) });
}

// POST /api/chats — upsert a chat for the signed-in user.
export async function POST(req: NextRequest) {
  const id = uid(await auth());
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  // Metered: each save writes to Redis — don't let one user drain the quota.
  const rl = await checkRateLimit(getIp(req), "relaxed");
  if (!rl.ok) return NextResponse.json({ error: "Too many saves. Slow down." }, { status: 429, headers: { "Retry-After": "60" } });

  // Bound payload size (a chat is capped at ~100 msgs × 8KB downstream anyway).
  if (Number(req.headers.get("content-length") || 0) > 200_000) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const c = (body as { chat?: unknown }).chat as Partial<Chat> | undefined;
  if (!c || typeof c.id !== "string" || !Array.isArray(c.messages) || c.messages.length === 0) {
    return NextResponse.json({ error: "Invalid chat." }, { status: 400 });
  }
  // Sanitize: cap messages + lengths; never trust client shape.
  const messages: ChatMsg[] = c.messages.slice(-100).flatMap((m) => {
    const mm = m as Partial<ChatMsg>;
    if ((mm.role !== "user" && mm.role !== "assistant") || typeof mm.content !== "string") return [];
    return [{ role: mm.role, content: mm.content.slice(0, 8000) }];
  });
  if (messages.length === 0) return NextResponse.json({ error: "Invalid messages." }, { status: 400 });

  const now = Date.now();
  const chat: Chat = {
    id: c.id.slice(0, 64),
    title: (typeof c.title === "string" && c.title.trim() ? c.title : messages[0].content).slice(0, 120),
    messages,
    createdAt: typeof c.createdAt === "number" ? c.createdAt : now,
    updatedAt: now,
  };
  await saveChat(id, chat);
  return NextResponse.json({ ok: true, chat });
}

// DELETE /api/chats — erase ALL of the signed-in user's saved chats (self-serve data deletion).
export async function DELETE() {
  const id = uid(await auth());
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  await deleteAllChats(id);
  return NextResponse.json({ ok: true });
}
