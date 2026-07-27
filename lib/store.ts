// Persistence for signed-in users (Upstash Redis). Chats + metadata are keyed by the
// authenticated Google user id — never by anything the client supplies.
//
// Layout per user:
//   chats:{uid}      hash  id → full Chat (messages included)   — read one at a time
//   chatmeta:{uid}   hash  id → ChatMeta (title + updatedAt)    — small, read for lists
// The split keeps sidebar listing / save-eviction from hauling every message body
// over the wire on each request.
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
const metaKey = (uid: string) => `chatmeta:${uid}`;
const MAX_CHATS = 100;

export async function listChats(uid: string): Promise<ChatMeta[]> {
  const r = db();
  if (!r) return [];
  let metas = Object.values((await r.hgetall<Record<string, ChatMeta>>(metaKey(uid))) || {});
  // Lazy migration: users saved before the meta hash existed — rebuild it once from the full hash.
  if (metas.length === 0) {
    const all = (await r.hgetall<Record<string, Chat>>(chatsKey(uid))) || {};
    metas = Object.values(all).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt }));
    if (metas.length > 0) {
      await r.hset(metaKey(uid), Object.fromEntries(metas.map((m) => [m.id, m])));
    }
  }
  return metas.sort((a, b) => b.updatedAt - a.updatedAt);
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
    if (oldest) {
      await r.hdel(chatsKey(uid), oldest.id);
      await r.hdel(metaKey(uid), oldest.id);
    }
  }
  await r.hset(chatsKey(uid), { [chat.id]: chat });
  await r.hset(metaKey(uid), { [chat.id]: { id: chat.id, title: chat.title, updatedAt: chat.updatedAt } });
}

export async function deleteChat(uid: string, id: string): Promise<void> {
  const r = db();
  if (!r) return;
  await r.hdel(chatsKey(uid), id);
  await r.hdel(metaKey(uid), id);
}

// Erase everything stored for a user (self-serve data deletion).
export async function deleteAllChats(uid: string): Promise<void> {
  const r = db();
  if (!r) return;
  await r.del(chatsKey(uid), metaKey(uid));
}
