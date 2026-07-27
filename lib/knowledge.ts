// Deterministic retrieval over the curated strategy corpus (data/knowledge.json) and the
// derived meta (data/meta.json). Like lib/compute.ts, these functions are the ONLY source
// the model narrates from for archetypes / roles / meta / lore — it never invents them.
import knowledge from "@/data/knowledge.json";
import meta from "@/data/meta.json";
import cards from "@/data/cards.json";
import { resolveCard } from "@/lib/compute";

type Archetype = (typeof knowledge.archetypes)[number];
type CardStat = (typeof meta.cardStats)[number];

const ARCHETYPES = knowledge.archetypes as Archetype[];
const ROLES = knowledge.roles as Record<string, { role: string; tags: string[] }>;
const CARD_STATS = meta.cardStats as CardStat[];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// name → per-card wiki strategy text (added by the extended fetch-cards pipeline; optional).
const STRATEGY = new Map<string, string>();
for (const c of (cards as { cards: { name: string; strategy?: string }[] }).cards) {
  if (c.strategy) STRATEGY.set(c.name, c.strategy);
}
const cardStat = (name: string) => CARD_STATS.find((c) => c.name === name) || null;

export function listArchetypes() {
  return {
    archetypes: ARCHETYPES.map((a) => ({
      id: a.id,
      name: a.name,
      definition: a.definition,
      exampleWinConditions: a.exampleWinConditions,
      skill: a.skill,
    })),
    deckBuildingRules: knowledge.deckTemplate.rules,
  };
}

export function getArchetype(name: string) {
  const q = norm(name);
  if (!q) return { error: "Name an archetype (beatdown, control, cycle, siege, bridge spam, bait, hybrid)." };
  const a =
    ARCHETYPES.find((x) => norm(x.id) === q || norm(x.name) === q) ||
    ARCHETYPES.find((x) => x.aliases.some((al) => norm(al) === q)) ||
    ARCHETYPES.find((x) => norm(x.name).includes(q) || q.includes(norm(x.id))) ||
    ARCHETYPES.find((x) => x.aliases.some((al) => norm(al).includes(q) || q.includes(norm(al))));
  if (!a)
    return {
      error: `No archetype matching "${name}".`,
      available: ARCHETYPES.map((x) => x.name),
    };
  return a;
}

// Role, tags, live meta standing, synergies, counters and wiki strategy for one card.
export function cardRole(name: string) {
  const c = resolveCard(name);
  if (!c) return { error: `No card matching "${name}".` };
  const role = ROLES[c.name] || { role: "unknown", tags: [] };
  const stat = cardStat(c.name);
  const synergies = knowledge.synergies
    .filter((s) => s.cards.includes(c.name))
    .map((s) => ({ with: s.cards.filter((x) => x !== c.name), note: s.note }));
  const counteredBy = knowledge.counters
    .filter((k) => norm(k.threat).includes(norm(c.name)))
    .flatMap((k) => k.answers);
  const thisCardCounters = knowledge.counters
    .filter((k) => k.answers.some((a) => norm(a).includes(norm(c.name))))
    .map((k) => k.threat);
  return {
    card: c.name,
    type: c.type,
    elixir: c.elixir,
    role: role.role,
    tags: role.tags,
    targetsAir: c.targets === "Air & Ground" || c.targets === "Air",
    meta: stat
      ? { useRate: stat.useRate, winRate: stat.winRate, rating: stat.rating, asOf: (meta as { fetchedAt: string }).fetchedAt }
      : null,
    synergiesWith: synergies,
    counteredBy: [...new Set(counteredBy)],
    counters: thisCardCounters,
    strategy: STRATEGY.get(c.name) || null,
  };
}

export type MetaArgs = {
  mode?: "cards" | "decks";
  archetype?: string;
  winCondition?: string;
  limit?: number;
};

export function getMeta(args: MetaArgs) {
  const asOf = (meta as { fetchedAt: string; source: string; sampleSize: number | null }).fetchedAt;
  const source = (meta as { source: string }).source;
  const sampleSize = (meta as { sampleSize: number | null }).sampleSize;
  const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 25);
  const mode = args.mode === "cards" ? "cards" : "decks";

  if (mode === "cards") {
    return {
      asOf,
      source,
      sampleSize,
      mode: "cards",
      cards: CARD_STATS.slice(0, limit),
    };
  }

  let decks = meta.topDecks as (typeof meta.topDecks)[number][];
  if (args.archetype) {
    const q = norm(args.archetype);
    decks = decks.filter((d) => norm(d.archetype) === q || norm(d.archetype).includes(q));
  }
  if (args.winCondition) {
    const wc = resolveCard(args.winCondition);
    if (wc) decks = decks.filter((d) => d.cards.includes(wc.name) || d.winCondition === wc.name);
  }
  return {
    asOf,
    source,
    sampleSize,
    mode: "decks",
    matched: decks.length,
    decks: decks.slice(0, limit),
  };
}

type NamedDeck = (typeof knowledge.namedDecks)[number];
const NAMED_DECKS = knowledge.namedDecks as NamedDeck[];
const ELIXIR = new Map(
  (cards as { cards: { name: string; elixir: number | null }[] }).cards.map((c) => [c.name, c.elixir])
);

// Identify a deck from its cards (or a name) and return its REAL, deck-specific matchups.
// This is the grounded answer to "what is this deck called / what beats it" — it overrides
// the coarse per-archetype tendencies whenever a signature deck is recognized.
export function deckMatchups(args: { cards?: string[]; name?: string }) {
  // Direct name match first.
  if (args.name) {
    const q = norm(args.name);
    const byName =
      NAMED_DECKS.find((d) => norm(d.name) === q || norm(d.id) === q) ||
      NAMED_DECKS.find((d) => d.aliases.some((a) => norm(a) === q)) ||
      NAMED_DECKS.find((d) => norm(d.name).includes(q) || d.aliases.some((a) => norm(a).includes(q)));
    if (byName) return { matched: true, ...byName };
  }

  const provided = (args.cards || []).map((c) => resolveCard(c)?.name).filter(Boolean) as string[];
  if (provided.length === 0 && !args.name) {
    return { error: "Provide the deck's cards (or a deck name) to identify it." };
  }

  // Score each named deck by how many of its signature cards the player runs.
  let best: { deck: NamedDeck; overlap: number } | null = null;
  for (const d of NAMED_DECKS) {
    const overlap = d.signature.filter((s) => provided.includes(s)).length;
    if (!best || overlap > best.overlap) best = { deck: d, overlap };
  }
  if (best && best.overlap >= 5) {
    return { matched: true, matchedCards: best.overlap, ...best.deck };
  }

  // No signature deck recognized → fall back to an archetype profile from the win condition
  // + average elixir, and be explicit that these are general tendencies, not this deck's.
  const winCon = provided.find((n) => (ROLES[n]?.role || "").startsWith("win-condition")) || null;
  const avg =
    provided.length > 0
      ? Math.round((provided.reduce((s, n) => s + (ELIXIR.get(n) || 0), 0) / provided.length) * 10) / 10
      : null;
  let archId = "hybrid";
  if (winCon && ["X-Bow", "Mortar"].includes(winCon)) archId = "siege";
  else if (winCon && ["Golem", "Lava Hound", "Giant", "Electro Giant", "Goblin Giant", "Elixir Golem"].includes(winCon)) archId = "beatdown";
  else if (avg != null && avg <= 3.1) archId = "cycle";
  else if (winCon && ["Battle Ram", "Ram Rider", "Elite Barbarians", "Mega Knight"].includes(winCon)) archId = "bridge-spam";
  const arch = ARCHETYPES.find((a) => a.id === archId);
  return {
    matched: false,
    note: "Not a recognized signature deck — these are general tendencies for its closest archetype, not this exact deck. Matchups depend on the specific cards.",
    winCondition: winCon,
    avgElixir: avg,
    archetype: arch?.name ?? archId,
    generallyStrongAgainst: arch?.winsAgainst ?? [],
    generallyToughAgainst: arch?.losesTo ?? [],
  };
}

export function loreLookup(topic: string) {
  const q = norm(topic || "");
  const entries = knowledge.lore;
  if (!q) return { topics: entries.map((e) => e.topic) };
  const hit =
    entries.find((e) => norm(e.topic) === q || e.aliases.some((a) => norm(a) === q)) ||
    entries.find(
      (e) =>
        norm(e.topic).includes(q) ||
        q.includes(norm(e.topic)) ||
        e.aliases.some((a) => norm(a).includes(q) || q.includes(norm(a)))
    );
  if (!hit) return { error: `No lore entry for "${topic}".`, topics: entries.map((e) => e.topic) };
  return { topic: hit.topic, text: hit.text, source: "Clash Royale Wiki (CC-BY-SA)" };
}
