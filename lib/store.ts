// Persistence for signed-in users (Upstash Redis). Chats + profile are keyed by the
// authenticated Google user id — never by anything the client supplies.
import { Redis } from "@upstash/redis";

let client: Redis | null = null;
function db(): Redis | null {
  if (client) return client;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  client = new Redis({ url, token });
  return client;
}
export function storageReady(): boolean {
  return !!db();
}

export type ChatMsg = { role: "user" | "assistant"; content: string };
export type Chat = { id: string; title: string; messages: ChatMsg[]; updatedAt: number; createdAt: number };
export type ChatMeta = { id: string; title: string; updatedAt: number };

const chatsKey = (uid: string) => `chats:${uid}`;
const profileKey = (uid: string) => `profile:${uid}`;
const MAX_CHATS = 100;

export async function listChats(uid: string): Promise<ChatMeta[]> {
  const r = db();
  if (!r) return [];
  const all = (await r.hgetall<Record<string, Chat>>(chatsKey(uid))) || {};
  return Object.values(all)
    .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getChat(uid: string, id: string): Promise<Chat | null> {
  const r = db();
  if (!r) return null;
  return (await r.hget<Chat>(chatsKey(uid), id)) ?? null;
}

export async function saveChat(uid: string, chat: Chat): Promise<void> {
  const r = db();
  if (!r) return;
  // Bound total chats per user — drop the oldest if over the cap.
  const metas = await listChats(uid);
  if (metas.length >= MAX_CHATS && !metas.find((m) => m.id === chat.id)) {
    const oldest = metas[metas.length - 1];
    if (oldest) await r.hdel(chatsKey(uid), oldest.id);
  }
  await r.hset(chatsKey(uid), { [chat.id]: chat });
}

export async function deleteChat(uid: string, id: string): Promise<void> {
  const r = db();
  if (!r) return;
  await r.hdel(chatsKey(uid), id);
}

export async function getProfile(uid: string): Promise<Record<string, unknown> | null> {
  const r = db();
  if (!r) return null;
  return (await r.hgetall(profileKey(uid))) ?? null;
}

export async function setProfile(uid: string, data: Record<string, unknown>): Promise<void> {
  const r = db();
  if (!r) return;
  await r.hset(profileKey(uid), data);
}
