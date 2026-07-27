// Deterministic 8-card deck assembler. Enforces the deckTemplate rules from
// data/knowledge.json using real cards (data/cards.json), their roles, and — when
// available — the derived meta ratings (data/meta.json) to prefer strong cards.
// The model narrates the result; it never invents card names or slots.
import knowledge from "@/data/knowledge.json";
import cards from "@/data/cards.json";
import meta from "@/data/meta.json";
import { resolveCard } from "@/lib/compute";

type RawCard = {
  name: string;
  type: string;
  elixir: number | null;
  targets: string | null;
  count: number | null;
};
const CARDS = (cards as { cards: RawCard[] }).cards;
const ROLES = knowledge.roles as Record<string, { role: string; tags: string[] }>;
const ARCHETYPES = knowledge.archetypes;
const RATING = new Map<string, number>(
  (meta.cardStats as { name: string; rating: number }[]).map((c) => [c.name, c.rating])
);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const hitsAir = (c: RawCard) => c.targets === "Air & Ground" || c.targets === "Air";
const roleOf = (name: string) => ROLES[name]?.role || "";
const tagsOf = (name: string) => ROLES[name]?.tags || [];
const isWinCon = (name: string) => roleOf(name).startsWith("win-condition");
const isSpell = (c: RawCard) => c.type === "Spell";
const isSplash = (c: RawCard) =>
  tagsOf(c.name).includes("splash") ||
  roleOf(c.name).includes("splash") ||
  (c.type === "Spell" && ["Arrows", "Zap", "The Log", "Giant Snowball", "Barbarian Barrel"].includes(c.name));
const isBuilding = (c: RawCard) => c.type === "Building";
const isDefensive = (c: RawCard) =>
  isBuilding(c) || roleOf(c.name).includes("mini-tank") || roleOf(c.name) === "tank";

// Event/2v2-only variants and cards that can't be a normal ladder deck slot.
const EXCLUDE = (name: string) =>
  /^super /i.test(name) || roleOf(name) === "tower-troop";

const byPreference = (a: RawCard, b: RawCard) => {
  const ra = RATING.get(a.name) ?? -100;
  const rb = RATING.get(b.name) ?? -100;
  if (rb !== ra) return rb - ra; // higher meta rating first
  return (a.elixir ?? 99) - (b.elixir ?? 99); // then cheaper
};

const cardByName = (name: string) => CARDS.find((c) => c.name === name);
const avgElixir = (deck: RawCard[]) =>
  Math.round((deck.reduce((s, c) => s + (c.elixir ?? 0), 0) / (deck.length || 1)) * 10) / 10;

export type DeckArgs = {
  winCondition?: string;
  archetype?: string;
  mustInclude?: string[];
  maxAvgElixir?: number;
};

export function buildDeck(args: DeckArgs) {
  const maxAvg = typeof args.maxAvgElixir === "number" && args.maxAvgElixir > 0
    ? args.maxAvgElixir
    : (knowledge.deckTemplate.defaultMaxAvgElixir as number);

  const arch = args.archetype
    ? ARCHETYPES.find((a) => norm(a.id) === norm(args.archetype!) || norm(a.name) === norm(args.archetype!) || a.aliases.some((al) => norm(al) === norm(args.archetype!)))
    : null;

  // 1) resolve the win condition: explicit → archetype default → best meta win condition.
  let winCon: RawCard | null = null;
  if (args.winCondition) {
    const r = resolveCard(args.winCondition);
    if (r && isWinCon(r.name)) winCon = cardByName(r.name) || null;
    else if (r) winCon = cardByName(r.name) || null; // honor even if role isn't tagged wincon
  }
  if (!winCon && arch) {
    for (const wc of arch.exampleWinConditions) {
      const c = cardByName(wc);
      if (c) { winCon = c; break; }
    }
  }
  if (!winCon) {
    winCon = CARDS.filter((c) => isWinCon(c.name) && !EXCLUDE(c.name)).sort(byPreference)[0] || null;
  }
  if (!winCon) return { error: "Could not determine a win condition." };

  const deck: RawCard[] = [winCon];
  const has = (c: RawCard) => deck.some((d) => d.name === c.name);
  const add = (c: RawCard | null | undefined) => {
    if (c && !has(c) && deck.length < 8) deck.push(c);
  };
  const warnings: string[] = [];

  // 2) honor mustInclude (resolved to real cards).
  for (const m of args.mustInclude || []) {
    const r = resolveCard(m);
    const c = r && cardByName(r.name);
    if (c) add(c);
    else warnings.push(`Ignored unknown card "${m}".`);
  }

  // candidate pool (excludes event variants, tower troops, the win condition, and dupes).
  const pool = () =>
    CARDS.filter((c) => !EXCLUDE(c.name) && !has(c)).sort(byPreference);

  const pickWhere = (pred: (c: RawCard) => boolean) => pool().find(pred);

  // 3) satisfy template requirements in priority order.
  // 3a. two air-defense cards.
  while (deck.filter((c) => hitsAir(c)).length < 2 && deck.length < 8) {
    const c = pickWhere((x) => hitsAir(x) && !isWinCon(x.name));
    if (!c) break;
    add(c);
  }
  // 3b. splash / swarm-clear.
  if (!deck.some(isSplash) && deck.length < 8) add(pickWhere((c) => isSplash(c) && !isSpell(c)) || pickWhere(isSplash));
  // 3c. a cheap spell (<=2).
  if (!deck.some((c) => isSpell(c) && (c.elixir ?? 9) <= 2) && deck.length < 8)
    add(pickWhere((c) => isSpell(c) && (c.elixir ?? 9) <= 2));
  // 3d. a medium spell (3-4).
  if (!deck.some((c) => isSpell(c) && (c.elixir ?? 0) >= 3 && (c.elixir ?? 0) <= 5) && deck.length < 8)
    add(pickWhere((c) => isSpell(c) && (c.elixir ?? 0) >= 3 && (c.elixir ?? 0) <= 5));
  // 3e. a building or strong defensive troop.
  if (!deck.some(isDefensive) && deck.length < 8) add(pickWhere(isBuilding) || pickWhere(isDefensive));

  // 4) fill remaining slots preferring low elixir to keep the average cyclable.
  while (deck.length < 8) {
    const remaining = pool();
    // prefer a card that keeps us under the elixir target; else best available.
    const underTarget = remaining.find(
      (c) => avgElixir([...deck, c]) <= maxAvg && !isSpell(c)
    );
    add(underTarget || remaining[0]);
    if (remaining.length === 0) break;
  }

  // 5) report which requirements are met.
  const airDef = deck.filter(hitsAir).length;
  const spells = deck.filter(isSpell);
  const template = {
    winCondition: winCon.name,
    airDefenseCards: airDef,
    hasSplash: deck.some(isSplash),
    spellCount: spells.length,
    hasBuildingOrDefense: deck.some(isDefensive),
  };
  if (airDef < 2) warnings.push("Fewer than 2 air defenders — weak to air decks.");
  if (spells.length < 1) warnings.push("No spell — struggles to finish and clear swarms.");
  if (!template.hasBuildingOrDefense) warnings.push("No building/defensive anchor — weak to fast win conditions.");

  return {
    deck: deck.map((c) => ({ name: c.name, elixir: c.elixir, role: roleOf(c.name) })),
    winCondition: winCon.name,
    archetype: arch?.id ?? null,
    avgElixir: avgElixir(deck),
    template,
    gameplan: arch?.gameplan ?? null,
    warnings,
    metaAsOf: (meta as { fetchedAt: string }).fetchedAt,
  };
}
