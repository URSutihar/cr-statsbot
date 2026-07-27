// Pulls current Clash Royale card stats from the Fandom wiki into data/cards.json.
//
// Coverage: every card page across all card categories — Troops, Buildings, Spells,
// Tower Troops and Champions — deduped. New cards (e.g. Ronin) and champions are
// included because we parse BOTH stat formats the wiki uses:
//   1. old:  {{#vardefine:hp_11|...}} / dmg_11   base level-11 values
//   2. new:  a per-level "unit-statistics-table" (Level | Hitpoints | Damage | DPS)
// For (2) we read the level-11 row (or the nearest available level and rebase to 11 via
// the 1.1^(level-11) scaling law). Every column of the primary attributes table is kept
// generically under `attributes`, plus any secondary table (champion Ability, Ronin
// Parry, etc.) under `extra`. `evolves` / `heroForm` flags come from the page text.
//
// NOT AVAILABLE from this source: troop mass/weight and building collision (hitbox)
// radius are not published in the wiki infoboxes (they're datamined). Everything the
// wiki does expose is captured.
//
// Refuses to overwrite data/cards.json if the parse looks broken (wiki format change).
//
// Run:  node scripts/fetch-cards.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const UA = { "User-Agent": "Mozilla/5.0 Chrome/120 cr-chatbot" };
const API = "https://clashroyale.fandom.com/api.php";
const __dirname = dirname(fileURLToPath(import.meta.url));

// Card categories to union. type is the default; a page's own infobox Type wins when present.
const CATEGORIES = [
  ["Troop_Cards", "Troop"],
  ["Building_Cards", "Building"],
  ["Spell_Cards", "Spell"],
  ["Tower_Troop_Cards", "Tower Troop"],
  ["Champion_Cards", "Troop"],
];

async function wikitext(page) {
  const url = `${API}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`;
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${page}: HTTP ${r.status}`);
  const j = await r.json();
  return j?.parse?.wikitext?.["*"] ?? "";
}

async function categoryMembers(cat) {
  const url = `${API}?action=query&list=categorymembers&cmtitle=Category:${encodeURIComponent(cat)}&cmlimit=500&cmtype=page&format=json`;
  const r = await fetch(url, { headers: UA });
  const j = await r.json();
  return (j?.query?.categorymembers ?? [])
    .map((x) => x.title)
    .filter((t) => !t.includes(":") && !t.includes("/")); // drop namespaced + sub-pages
}

// Strip wiki markup from a table cell → plain text.
function cleanCell(c) {
  return c
    .replace(/^\s*\|/, "")
    .replace(/\{\{Icon[^}]*\}\}/gi, "")
    .replace(/\{\{Rarity\|([^}]+)\}\}/gi, "$1")
    .replace(/\{\{Dps\|([0-9.]+)\|([0-9.]+)\}\}/gi, (_m, d, s) => String(Math.round(Number(d) / Number(s))))
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/'''?/g, "")
    .replace(/,/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
const numOf = (s) => {
  const m = String(s ?? "").replace(/,/g, "").match(/-?[0-9.]+/);
  return m ? parseFloat(m[0]) : null;
};
const scaleTo11 = (val, fromLevel) => Math.round(val * Math.pow(1.1, 11 - fromLevel));

// Parse a wikitable by id: return { headers:[], rows:[[...]] } with cleaned cells.
function parseTableById(t, id) {
  const marker = `id="${id}"`;
  const i = t.indexOf(marker);
  if (i < 0) return null;
  // Slice to the table close (|}) after the marker.
  const end = t.indexOf("\n|}", i);
  const seg = t.slice(i, end < 0 ? i + 4000 : end);
  const headers = [...seg.matchAll(/!\s*scope="col"\s*\|\s*([^\n<{|]+)/g)].map((m) => m[1].trim());
  // Data rows: each starts after a |- and is a run of |cell lines.
  const rows = [];
  const blocks = seg.split(/\|-\s*\n/).slice(1); // drop header block
  for (const b of blocks) {
    const lines = b.split("\n").filter((l) => l.startsWith("|") && !l.startsWith("|}"));
    if (!lines.length) continue;
    // Cells can be one-per-line (|x) or inline (|a||b). Normalize both.
    const cells = lines.join("\n").split(/\|\||\n\|/).map((c) => cleanCell(c)).filter((c, idx) => !(idx === 0 && c === ""));
    if (cells.length) rows.push(cells);
  }
  return { headers, rows };
}

// Extract a wiki section's prose (e.g. == Strategy ==) as cleaned plain text.
// Grabs everything from the section heading to the next same-or-higher heading, strips
// wiki markup and bullet syntax, and trims to a few sentences so it stays context-cheap.
function extractSection(t, heading) {
  const re = new RegExp(`==+\\s*${heading}\\s*==+`, "i");
  const m = t.match(re);
  if (!m) return null;
  const start = m.index + m[0].length;
  const rest = t.slice(start);
  const next = rest.search(/\n==+[^=]/); // next heading of any level
  let body = next >= 0 ? rest.slice(0, next) : rest;
  body = body
    .replace(/\{\{[^{}]*\}\}/g, "") // templates
    .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, "$1") // [[Link|text]] → text
    .replace(/\[\[([^\]]+)\]\]/g, "$1") // [[Link]] → Link
    .replace(/'''?/g, "") // bold/italic
    .replace(/<[^>]+>/g, " ") // html/refs
    .replace(/^[*#:;]+\s?/gm, "") // list/indent markers
    .replace(/\n{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (body.length < 20) return null;
  return body.slice(0, 600);
}

// Zip a single-data-row attributes table (headers → values) into an object.
function attrObject(table) {
  const out = {};
  if (!table || !table.rows.length) return out;
  const row = table.rows[0];
  table.headers.forEach((h, i) => { if (row[i] !== undefined) out[h] = row[i]; });
  return out;
}

function parseAttributes(t, defaultType) {
  const out = { type: defaultType, rarity: null, elixir: null, hitSpeed: null, targets: null, flying: false, count: null };
  const rarity = t.match(/\{\{Rarity\|(\w+)\}\}/);
  if (rarity) out.rarity = rarity[1];
  const infobox = t.match(/\{\{Card Infobox\|([^}]+)\}\}/);
  const ib = {};
  if (infobox) for (const kv of infobox[1].split("|")) { const [k, v] = kv.split("="); if (k && v) ib[k.trim()] = v.trim(); }
  if (ib.Cost) out.elixir = parseInt(ib.Cost, 10) || out.elixir;
  if (ib.Type) out.type = ib.Type;
  if (ib.Rarity) out.rarity = ib.Rarity;
  if (ib.Arena) out.arena = ib.Arena;
  if (ib.ReleaseDate) out.releaseDate = ib.ReleaseDate;
  if (ib.AbilityCost) out.abilityCost = parseInt(ib.AbilityCost, 10) || null;

  const attrTable = parseTableById(t, "unit-attributes-table");
  const attr = attrObject(attrTable);
  if (Object.keys(attr).length) {
    out.attributes = attr;
    out.hitSpeed = numOf(attr["Hit Speed"]);
    out.firstHitSpeed = numOf(attr["First Hit Speed"]);
    out.deployTime = attr["Deploy Time"] || null;
    out.speed = attr["Speed"] || null;
    out.range = attr["Range"] || null;
    out.radius = attr["Radius"] || null;
    out.duration = attr["Duration"] || null;
    out.lifetime = attr["Lifetime"] || attr["Life Time"] || null;
    out.targets = attr["Target"] || out.targets;
    out.transport = attr["Transport"] || null;
    out.flying = /Air/i.test(attr["Transport"] || "");
    if (attr["Count"]) out.count = parseInt(String(attr["Count"]).replace(/\D/g, ""), 10) || 1;
    if (!out.elixir && attr["Cost"]) out.elixir = parseInt(String(attr["Cost"]).replace(/\D/g, ""), 10) || null;
  }

  // Secondary attribute table (Champion Ability, Ronin Parry, etc.) — keep verbatim.
  const secondary = attrObject(parseTableById(t, "unit-attributes-table-secondary"));
  if (Object.keys(secondary).length) out.extra = secondary;

  out.evolves = /allowed the .+ to \[\[Card Evolution\|Evolve\]\]|Evolution\|Evolved/i.test(t) || /id="evo/i.test(t);
  out.heroForm = /\[\[Heroes\|Hero\]\] form|added the .+ Hero form/i.test(t);
  return out;
}

// Level-11 hp/dmg for each unit, from either the vardefine base values or the
// per-level statistics table.
function parseUnits(t) {
  const hp = {};
  const dmg = {};
  // (1) old vardefine format
  const re = /vardefine:\s*([\w]*?)(hp|dmg)(?:_11|_base)?\s*\|\s*([0-9]+)/g;
  let m;
  while ((m = re.exec(t))) {
    const key = (m[1] || "main").replace(/_$/, "") || "main";
    const val = parseInt(m[3], 10);
    if (m[2] === "hp") hp[key] = val;
    else dmg[key] = val;
  }
  const crownFromVar = dmg.crown ?? null;
  delete dmg.crown;

  let crownTowerDamage = crownFromVar;

  // (2) new per-level statistics table — read level 11 (or nearest, rebased to 11).
  if (Object.keys(hp).length === 0 && Object.keys(dmg).length === 0) {
    const stats = parseTableById(t, "unit-statistics-table");
    if (stats && stats.rows.length) {
      const li = stats.headers.findIndex((h) => /Level/i.test(h));
      const hi = stats.headers.findIndex((h) => /Hitpoint/i.test(h));
      const di = stats.headers.findIndex((h) => /^Damage$/i.test(h) || /Area Damage/i.test(h) || /^Damage /i.test(h));
      let picked = null;
      for (const row of stats.rows) {
        const lvl = numOf(row[li]);
        if (lvl === 11) { picked = { lvl, hp: numOf(row[hi]), dmg: di >= 0 ? numOf(row[di]) : null }; break; }
        if (!picked) picked = { lvl, hp: numOf(row[hi]), dmg: di >= 0 ? numOf(row[di]) : null };
      }
      if (picked && picked.hp != null) {
        hp.main = picked.lvl === 11 ? picked.hp : scaleTo11(picked.hp, picked.lvl);
        if (picked.dmg != null) dmg.main = picked.lvl === 11 ? picked.dmg : scaleTo11(picked.dmg, picked.lvl);
      }
    }
  }

  // Spell crown-tower damage: modern spells put it in a second statistics-style block.
  if (crownTowerDamage == null) {
    const crownVar = t.match(/vardefine:\s*crown_dmg(?:_11)?\s*\|\s*([0-9]+)/);
    if (crownVar) crownTowerDamage = parseInt(crownVar[1], 10);
  }

  const units = [];
  for (const key of new Set([...Object.keys(hp), ...Object.keys(dmg)])) {
    units.push({ unit: key === "main" ? null : key, hp: hp[key] ?? null, damage: dmg[key] ?? dmg.main ?? null });
  }
  return { units, crownTowerDamage };
}

async function fetchCard(name, type) {
  const t = await wikitext(name);
  const attr = parseAttributes(t, type);
  const { units, crownTowerDamage } = parseUnits(t);
  // Keep metadata-only cards (utility spells like Clone / Heal / Mirror have no
  // hp/damage) as long as the page yielded a real attributes table.
  if (units.length === 0 && !attr.attributes) return null;
  const strategy = extractSection(t, "Strategy");
  return { name, ...attr, crownTowerDamage, strategy, units };
}

// Refuse to write an obviously-broken dataset (wiki template change, network flake).
function sanityCheck(cards) {
  const problems = [];
  if (cards.length < 140) problems.push(`only ${cards.length} cards (expected 140+)`);
  const byType = (ty) => cards.filter((c) => c.type === ty).length;
  if (byType("Spell") < 10) problems.push(`only ${byType("Spell")} spells`);
  const need = ["Knight", "Fireball", "Ronin", "Archer Queen"];
  for (const n of need) {
    const c = cards.find((x) => x.name === n || x.name === n + ".");
    if (!c) problems.push(`missing expected card: ${n}`);
  }
  const knight = cards.find((c) => c.name === "Knight");
  const kHp = knight?.units?.[0]?.hp;
  if (!kHp || kHp < 800 || kHp > 3000) problems.push(`Knight hp looks wrong: ${kHp}`);
  const withStrategy = cards.filter((c) => c.strategy).length;
  if (withStrategy < cards.length * 0.4) problems.push(`only ${withStrategy}/${cards.length} cards have strategy text (parser may have broken)`);
  return problems;
}

async function run() {
  const seen = new Map(); // name → type (first category wins for type default)
  for (const [cat, type] of CATEGORIES) {
    for (const name of await categoryMembers(cat)) {
      if (!seen.has(name)) seen.set(name, type);
    }
  }
  const cards = [];
  for (const [name, type] of seen) {
    try {
      const c = await fetchCard(name, type);
      if (c) cards.push(c);
      else console.warn("skip (no stats):", name);
    } catch (e) {
      console.warn("err:", name, e.message);
    }
  }
  const problems = sanityCheck(cards);
  if (problems.length) {
    console.error("SANITY CHECK FAILED — not writing cards.json:");
    for (const p of problems) console.error("  -", p);
    process.exit(1);
  }
  const payload = {
    fetchedAt: new Date().toISOString(),
    scaling: "value = base_L11 * 1.1^(level-11)",
    source: "Clash Royale Wiki (clashroyale.fandom.com), CC-BY-SA",
    cards,
  };
  writeFileSync(join(__dirname, "..", "data", "cards.json"), JSON.stringify(payload, null, 2));
  const n = (ty) => cards.filter((c) => c.type === ty).length;
  console.log(`wrote ${cards.length} cards — ${n("Troop")} troops, ${n("Building")} buildings, ${n("Spell")} spells, ${n("Tower Troop")} tower troops`);
}

run();
