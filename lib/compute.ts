// Deterministic stat math over data/cards.json. All numbers come from here — the
// LLM never computes them, it only calls these functions and narrates the result.
import data from "@/data/cards.json";

type Unit = { unit: string | null; hp: number | null; damage: number | null };
type Card = {
  name: string;
  type: string; // "Troop" | "Building" | "Spell" | "Tower Troop"
  rarity: string | null;
  elixir: number | null;
  hitSpeed: number | null;
  firstHitSpeed?: number | null;
  deployTime?: string | null;
  speed?: string | null; // e.g. "Very Fast (120)"
  range?: string | null; // e.g. "Melee: Medium (1.2)" or "6"
  radius?: string | null; // spells / splash
  duration?: string | null; // e.g. Rage, Freeze
  lifetime?: string | null;
  targets: string | null; // "Ground" | "Air & Ground" | "Air" | "Buildings" | null
  transport?: string | null; // "Ground" | "Air" (how the unit itself moves)
  flying: boolean;
  count: number | null;
  arena?: string | null;
  releaseDate?: string | null;
  abilityCost?: number | null; // champions: elixir to activate ability
  evolves?: boolean; // has a Card Evolution
  heroForm?: boolean; // has a Hero form
  crownTowerDamage?: number | null; // spells: reduced damage vs crown towers (level-11 base)
  attributes?: Record<string, string>; // every field the wiki's primary table lists
  extra?: Record<string, string>; // secondary table: champion Ability, Ronin Parry, etc.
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

// Primary attacking unit (the card's own body, else first listed). Null for
// metadata-only cards (utility spells with no combat units).
function mainUnit(c: Card): Unit | null {
  if (c.units.length === 0) return null;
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
    radius: c.radius ?? null,
    duration: c.duration ?? null,
    lifetime: c.lifetime ?? null,
    targets: c.targets,
    transport: c.transport ?? null,
    flying: c.flying,
    count: c.count,
    arena: c.arena ?? null,
    releaseDate: c.releaseDate ?? null,
    evolves: c.evolves ?? false,
    heroForm: c.heroForm ?? false,
    abilityCost: c.abilityCost ?? null,
    // Champion ability / Ronin parry / tower-troop special stats, verbatim from the wiki.
    special: c.extra ?? null,
    // Spells deal reduced damage to crown towers — surfaced so the model never guesses it.
    crownTowerDamage: c.crownTowerDamage != null ? scale(c.crownTowerDamage, level) : null,
    units: c.units.map((u) => ({
      unit: u.unit ?? c.name,
      hitpoints: u.hp != null ? scale(u.hp, level) : null,
      damagePerHit: u.damage != null ? scale(u.damage, level) : null,
      dps: u.damage != null && c.hitSpeed ? Math.round(scale(u.damage, level) / c.hitSpeed) : null,
    })),
  };
}

// Every card/unit `attacker` kills in a single hit at `level`.
export function oneShotTargets(attackerName: string, level = 11) {
  const a = resolveCard(attackerName);
  if (!a) return { error: `No card matching "${attackerName}".` };
  const dmg = mainUnit(a)?.damage ?? null;
  if (dmg == null) return { error: `${a.name} has no attack damage.` };
  const dmgAtL = scale(dmg, level);
  const aHitsAir = hitsAir(a);
  const hits: { target: string; hitpoints: number }[] = [];
  for (const c of CARDS) {
    if (c.flying && !aHitsAir) continue; // can't reach it
    for (const u of c.units) {
      if (u.hp == null) continue; // spells have no hitpoints — nothing to one-shot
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
  const dmgA = mainUnit(a)?.damage ?? null;
  const dmgB = mainUnit(b)?.damage ?? null;
  if (dmgA == null || dmgB == null) return { error: "One attacker has no attack damage." };
  const dA = scale(dmgA, level);
  const dB = scale(dmgB, level);
  const aAir = hitsAir(a);
  const bAir = hitsAir(b);
  const result: { target: string; hitpoints: number }[] = [];
  for (const c of CARDS) {
    if (c.name === a.name || c.name === b.name) continue;
    for (const u of c.units) {
      if (u.hp == null) continue;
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

// Parse a range string ("5", "Melee: Medium (1.2)", "Melee: Long (1.6)") → number.
function parseRange(r: string | null | undefined): number | null {
  if (!r) return null;
  const paren = String(r).match(/\(([\d.]+)\)/);
  if (paren) return parseFloat(paren[1]);
  const m = String(r).match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
}

const isSpell = (c: Card) => c.type === "Spell";

// Can `atk` even direct an attack at `def`? Buildings-only attackers (Balloon, Giant, Hog,
// Golem, Battle Ram…) damage ONLY buildings; grounded attackers can't hit flyers.
function canTarget(atk: Card, def: Card): boolean {
  if (atk.targets === "Buildings") return def.type === "Building";
  if (def.flying && !hitsAir(atk)) return false;
  return true;
}
// Spells whose damage is over-time / repeated, so "does it one-shot" is the wrong model.
const DOT_SPELLS = new Set(["Poison", "Graveyard", "Rage", "Heal", "Clone", "Freeze", "Tornado", "Mirror", "Rocket Silo", "Void", "Goblin Curse", "Vines", "Earthquake"]);

// One direction: can `atk` kill `def`, in how many hits / how long, at this level.
function attackProfile(atk: Card, def: Card, level: number) {
  const du = mainUnit(def);
  if (!du || du.hp == null) return { killable: false, reason: `${def.name} has no hitpoints to damage.` };
  const au = mainUnit(atk);
  if (!au || au.damage == null) return { killable: false, reason: `${atk.name} has no attack damage.` };

  const reaches = canTarget(atk, def);
  const dmg = scale(au.damage, level);
  const hp = scale(du.hp, level);

  if (isSpell(atk)) {
    const oneShot = reaches && dmg >= hp;
    return {
      reaches,
      damage: dmg,
      targetHp: hp,
      oneShotKill: oneShot,
      overTime: DOT_SPELLS.has(atk.name),
      note: DOT_SPELLS.has(atk.name)
        ? `${atk.name} deals damage over time / has special effects — single-hit math understates it.`
        : undefined,
    };
  }

  if (!reaches) return { killable: false, reaches: false, reason: `${atk.name} cannot target ${def.name} (it's flying).` };
  const hitsToKill = Math.ceil(hp / dmg);
  const first = atk.firstHitSpeed ?? atk.hitSpeed ?? 0;
  const hs = atk.hitSpeed ?? 0;
  const timeToKillSec = Math.round((first + (hitsToKill - 1) * hs) * 100) / 100;
  return {
    reaches: true,
    damagePerHit: dmg,
    targetHp: hp,
    hitsToKill,
    timeToKillSec,
    oneShotKill: hitsToKill === 1,
    dps: hs ? Math.round(dmg / hs) : null,
  };
}

// Head-to-head between two cards at a level: kill math both ways, a 1v1 "who wins" verdict
// (raw stats only), and range comparison. Deterministic — the model narrates, never guesses.
export function cardInteraction(nameA: string, nameB: string, level = 11) {
  const a = resolveCard(nameA);
  const b = resolveCard(nameB);
  if (!a) return { error: `No card matching "${nameA}".` };
  if (!b) return { error: `No card matching "${nameB}".` };
  if (a.name === b.name) return { error: "Pick two different cards." };

  const aVsB = attackProfile(a, b, level);
  const bVsA = attackProfile(b, a, level);

  const notes: string[] = [];
  // 1v1 duel verdict — only meaningful for two attacking units (not spells/utility).
  let duel: string;
  const aCanHit = !isSpell(a) && "timeToKillSec" in aVsB && (aVsB as any).reaches;
  const bCanHit = !isSpell(b) && "timeToKillSec" in bVsA && (bVsA as any).reaches;
  if (isSpell(a) || isSpell(b)) {
    duel = "not applicable (one side is a spell — see the kill math above)";
  } else if (!aCanHit && !bCanHit) {
    duel = "neither can damage the other (reach/target mismatch)";
  } else if (aCanHit && !bCanHit) {
    duel = `${a.name} wins — ${b.name} can't hit back`;
  } else if (bCanHit && !aCanHit) {
    duel = `${b.name} wins — ${a.name} can't hit back`;
  } else {
    const ta = (aVsB as any).timeToKillSec as number;
    const tb = (bVsA as any).timeToKillSec as number;
    if (Math.abs(ta - tb) < 0.15) duel = `roughly even (${a.name} ${ta}s vs ${b.name} ${tb}s to kill)`;
    else duel = `${ta < tb ? a.name : b.name} wins the 1v1 (kills in ${Math.min(ta, tb)}s vs ${Math.max(ta, tb)}s)`;
  }

  // Range comparison (who can attack from further).
  const ra = parseRange(a.range);
  const rb = parseRange(b.range);
  let range: string | null = null;
  if (ra != null && rb != null) {
    range = ra === rb ? "equal range" : `${ra > rb ? a.name : b.name} outranges (${Math.max(ra, rb)} vs ${Math.min(ra, rb)})`;
  }

  if ((a.count ?? 1) > 1 || (b.count ?? 1) > 1)
    notes.push("One or both are multi-unit (swarm) — this is per-unit math; a full group has more total HP/DPS.");
  if (a.abilityCost != null || b.abilityCost != null || a.extra || b.extra)
    notes.push("Champion abilities / special mechanics are not modeled here — they can change the result.");
  notes.push("Raw-stat math only: ignores deploy time, positioning, splash, tower/support, and shields.");

  const summary = (c: Card) => ({ name: c.name, type: c.type, elixir: c.elixir, targets: c.targets, flying: c.flying, range: c.range ?? null });
  return {
    level,
    matchup: `${a.name} vs ${b.name}`,
    cards: { a: summary(a), b: summary(b) },
    [`${a.name}_attacking_${b.name}`]: aVsB,
    [`${b.name}_attacking_${a.name}`]: bVsA,
    duel,
    range,
    notes,
  };
}

// Filter/count cards by property — for "how many flying cards", "list all epics", etc.
export function filterCards(f: {
  flying?: boolean;
  type?: string; // "Troop" | "Building" | "Spell"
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
