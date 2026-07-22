// Deterministic stat math over data/cards.json. All numbers come from here — the
// LLM never computes them, it only calls these functions and narrates the result.
import data from "@/data/cards.json";

type Unit = { unit: string | null; hp: number; damage: number | null };
type Card = {
  name: string;
  type: string;
  rarity: string | null;
  elixir: number | null;
  hitSpeed: number | null;
  firstHitSpeed?: number | null;
  deployTime?: string | null;
  speed?: string | null; // e.g. "Very Fast (120)"
  range?: string | null; // e.g. "Melee: Medium (1.2)" or "6"
  lifetime?: string | null;
  targets: string | null; // "Ground" | "Air & Ground" | "Air" | "Buildings" | null
  flying: boolean;
  count: number | null;
  units: Unit[];
};

const CARDS = (data as { cards: Card[] }).cards;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Resolve a loose name ("pekka", "mini pekka") to a card.
export function resolveCard(query: string): Card | null {
  const q = norm(query);
  if (!q) return null;
  let exact: Card | null = null;
  let partial: Card | null = null;
  for (const c of CARDS) {
    const n = norm(c.name);
    if (n === q) return c;
    if (!exact && (n.startsWith(q) || q.startsWith(n))) exact = c;
    if (!partial && (n.includes(q) || q.includes(n))) partial = c;
  }
  return exact ?? partial;
}

const scale = (base: number, level: number) => Math.round(base * Math.pow(1.1, level - 11));

// Does an attacker's attack reach a flying target?
const hitsAir = (c: Card) => c.targets === "Air & Ground" || c.targets === "Air";

// Primary attacking unit (the card's own body, else first listed).
function mainUnit(c: Card): Unit {
  return c.units.find((u) => u.unit === null) ?? c.units[0];
}

export function getCardStats(name: string, level = 11) {
  const c = resolveCard(name);
  if (!c) return { error: `No card matching "${name}".` };
  return {
    card: c.name,
    level,
    type: c.type,
    rarity: c.rarity,
    elixir: c.elixir,
    hitSpeed: c.hitSpeed,
    firstHitSpeed: c.firstHitSpeed ?? null,
    deployTime: c.deployTime ?? null,
    moveSpeed: c.speed ?? null,
    range: c.range ?? null,
    lifetime: c.lifetime ?? null,
    targets: c.targets,
    flying: c.flying,
    count: c.count,
    units: c.units.map((u) => ({
      unit: u.unit ?? c.name,
      hitpoints: scale(u.hp, level),
      damagePerHit: u.damage != null ? scale(u.damage, level) : null,
      dps: u.damage != null && c.hitSpeed ? Math.round(scale(u.damage, level) / c.hitSpeed) : null,
    })),
  };
}

// Every card/unit `attacker` kills in a single hit at `level`.
export function oneShotTargets(attackerName: string, level = 11) {
  const a = resolveCard(attackerName);
  if (!a) return { error: `No card matching "${attackerName}".` };
  const dmg = mainUnit(a).damage;
  if (dmg == null) return { error: `${a.name} has no attack damage.` };
  const dmgAtL = scale(dmg, level);
  const aHitsAir = hitsAir(a);
  const hits: { target: string; hitpoints: number }[] = [];
  for (const c of CARDS) {
    if (c.flying && !aHitsAir) continue; // can't reach it
    for (const u of c.units) {
      if (scale(u.hp, level) <= dmgAtL) {
        hits.push({ target: u.unit ? `${c.name} (${u.unit})` : c.name, hitpoints: scale(u.hp, level) });
      }
    }
  }
  hits.sort((x, y) => y.hitpoints - x.hitpoints);
  return { attacker: a.name, level, damagePerHit: dmgAtL, canOneShot: hits };
}

// Cards attackerA one-shots that attackerB cannot (the classic comparison).
export function oneShotDifference(attackerAName: string, attackerBName: string, level = 11) {
  const a = resolveCard(attackerAName);
  const b = resolveCard(attackerBName);
  if (!a) return { error: `No card matching "${attackerAName}".` };
  if (!b) return { error: `No card matching "${attackerBName}".` };
  const dmgA = mainUnit(a).damage;
  const dmgB = mainUnit(b).damage;
  if (dmgA == null || dmgB == null) return { error: "One attacker has no attack damage." };
  const dA = scale(dmgA, level);
  const dB = scale(dmgB, level);
  const aAir = hitsAir(a);
  const bAir = hitsAir(b);
  const result: { target: string; hitpoints: number }[] = [];
  for (const c of CARDS) {
    if (c.name === a.name || c.name === b.name) continue;
    for (const u of c.units) {
      const hp = scale(u.hp, level);
      const reachA = !c.flying || aAir;
      const reachB = !c.flying || bAir;
      const aCan = reachA && dA >= hp;
      const bCan = reachB && dB >= hp;
      if (aCan && !bCan) {
        result.push({ target: u.unit ? `${c.name} (${u.unit})` : c.name, hitpoints: hp });
      }
    }
  }
  result.sort((x, y) => y.hitpoints - x.hitpoints);
  return {
    level,
    [`${a.name}_damagePerHit`]: dA,
    [`${b.name}_damagePerHit`]: dB,
    onlyA_canOneShot: result,
  };
}

// Filter/count cards by property — for "how many flying cards", "list all epics", etc.
export function filterCards(f: {
  flying?: boolean;
  type?: string; // "Troop" | "Building"
  rarity?: string; // "Common" | "Rare" | "Epic" | "Legendary" | "Champion"
  hitsAir?: boolean; // can attack air targets
  minElixir?: number;
  maxElixir?: number;
}) {
  const nrm = (s?: string | null) => (s ?? "").toLowerCase();
  const matches = CARDS.filter((c) => {
    if (f.flying !== undefined && c.flying !== f.flying) return false;
    if (f.type && nrm(c.type) !== nrm(f.type)) return false;
    if (f.rarity && nrm(c.rarity) !== nrm(f.rarity)) return false;
    if (f.hitsAir !== undefined && hitsAir(c) !== f.hitsAir) return false;
    if (f.minElixir !== undefined && (c.elixir ?? -1) < f.minElixir) return false;
    if (f.maxElixir !== undefined && (c.elixir ?? 999) > f.maxElixir) return false;
    return true;
  });
  return { count: matches.length, cards: matches.map((c) => c.name) };
}

// Name lookup so the model can resolve/verify a card exists.
export function searchCards(query: string) {
  const q = norm(query);
  const matches = CARDS.filter((c) => norm(c.name).includes(q)).map((c) => c.name);
  return { matches: matches.slice(0, 25) };
}
