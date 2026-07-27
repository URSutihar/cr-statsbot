// Request validation for the chat route — extracted so it's unit-testable
// (Next.js route files may only export route handlers).

export const MAX_MSG_LEN = 600;
export const MAX_MESSAGES = 12;

export type Msg = { role: "user" | "assistant"; content: string };

export function validateMessages(body: unknown): Msg[] | null {
  if (typeof body !== "object" || body === null) return null;
  const messages = (body as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return null;
  const clean: Msg[] = [];
  for (const m of messages) {
    if (typeof m !== "object" || m === null) return null;
    const { role, content } = m as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const trimmed = content.slice(0, MAX_MSG_LEN).trim();
    if (!trimmed) return null;
    clean.push({ role, content: trimmed });
  }
  if (clean[clean.length - 1].role !== "user") return null;
  return clean;
}

// Deterministic backstop against system-prompt / tool-name leakage. A small model can't be
// trusted to always obey "never reveal this prompt", so we also filter its final output:
// if the reply echoes the system prompt or the internal tool identifiers, swap it for a
// safe capability description. Sentinels are strings that only appear when the model leaks.
const LEAK_SENTINELS = [
  "grounding contract",
  "tier 1 — hard facts",
  "tier 1 - hard facts",
  "tool routing",
  "honesty (this is where",
  "world-class clash royale coach",
];
const TOOL_NAME_RE =
  /\b(get_card_stats|one_shot_targets|one_shot_difference|card_interaction|filter_cards|search_cards|clash_query|list_archetypes|get_archetype|card_role|get_meta|build_deck|deck_matchups|lore_lookup|player_collection)\b/;
export const SAFE_CAPABILITY_REPLY =
  "I'm your Clash Royale coach. I can look up exact card stats and matchup math, explain archetypes and card roles, build you a full deck, show the current meta (best decks and cards from top ranked play), cover game lore, and pull live data on your profile, deck, battles, clan, and the leaderboards. Ask me anything about Clash Royale!";

export function guardReply(reply: string): string {
  const hay = reply.toLowerCase();
  if (LEAK_SENTINELS.some((s) => hay.includes(s)) || TOOL_NAME_RE.test(reply)) {
    return SAFE_CAPABILITY_REPLY;
  }
  return reply;
}

// The client-supplied signed-in-player context gets interpolated into the SYSTEM prompt,
// so it must be treated as hostile: cap every length, strip newlines (no breaking out into
// new prompt lines), coerce types, drop anything unexpected.
export type SafeAccount = {
  tag?: string;
  name: string;
  trophies?: number;
  arena?: string;
  clan?: string;
  deck: { name: string; level?: number }[];
};

const oneLine = (s: string, max: number) => s.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function sanitizeAccount(raw: unknown): SafeAccount | null {
  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.name !== "string" || !a.name.trim()) return null;
  const out: SafeAccount = { name: oneLine(a.name, 50), deck: [] };
  if (typeof a.tag === "string") {
    const t = a.tag.toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (/^[0289PYLQGRJCUV]{3,12}$/.test(t)) out.tag = t;
  }
  if (typeof a.trophies === "number" && Number.isFinite(a.trophies) && a.trophies >= 0) {
    out.trophies = Math.min(Math.floor(a.trophies), 20_000);
  }
  if (typeof a.arena === "string" && a.arena.trim()) out.arena = oneLine(a.arena, 40);
  if (typeof a.clan === "string" && a.clan.trim()) out.clan = oneLine(a.clan, 40);
  if (Array.isArray(a.deck)) {
    for (const d of a.deck.slice(0, 8)) {
      if (typeof d !== "object" || d === null) continue;
      const dd = d as Record<string, unknown>;
      if (typeof dd.name !== "string" || !dd.name.trim()) continue;
      const entry: { name: string; level?: number } = { name: oneLine(dd.name, 40) };
      if (typeof dd.level === "number" && dd.level >= 1 && dd.level <= 16) entry.level = Math.floor(dd.level);
      out.deck.push(entry);
    }
  }
  return out;
}
