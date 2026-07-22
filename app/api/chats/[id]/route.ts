import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getChat, deleteChat } from "@/lib/store";

export const runtime = "nodejs";

function uid(session: unknown): string | null {
  return (session as { user?: { id?: string } })?.user?.id ?? null;
}

// GET /api/chats/:id — full chat (owner only; keyed by session user id).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const id = uid(await auth());
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const chat = await getChat(id, params.id);
  if (!chat) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ chat });
}

// DELETE /api/chats/:id
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const id = uid(await auth());
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  await deleteChat(id, params.id);
  return NextResponse.json({ ok: true });
}
