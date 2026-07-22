// Pulls current Clash Royale card stats from the Fandom wiki and writes data/cards.json.
// The wiki stores level-11 base values (hp_11 / dmg_11) plus a hit speed, and computes every
// other level with value = base * 1.1^(level-11). We store the base values and let the app scale.
//
// Run:  node scripts/fetch-cards.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const UA = { "User-Agent": "Mozilla/5.0 Chrome/120 cr-chatbot" };
const API = "https://clashroyale.fandom.com/api.php";
const __dirname = dirname(fileURLToPath(import.meta.url));

async function wikitext(page) {
  const url = `${API}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`;
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${page}: HTTP ${r.status}`);
  const j = await r.json();
  return j?.parse?.wikitext?.["*"] ?? "";
}

async function categoryMembers(cat) {
  const url = `${API}?action=query&list=categorymembers&cmtitle=Category:${encodeURIComponent(cat)}&cmlimit=500&format=json`;
  const r = await fetch(url, { headers: UA });
  const j = await r.json();
  return (j?.query?.categorymembers ?? [])
    .map((x) => x.title)
    .filter((t) => !t.includes(":") && !t.includes("/")); // drop sub-pages (Evolution/Hero)
}

// Strip wiki markup from a table cell → plain text.
function cleanCell(c) {
  return c
    .replace(/^\s*\|/, "")
    .replace(/\{\{Icon[^}]*\}\}/gi, "")
    .replace(/\{\{Rarity\|([^}]+)\}\}/gi, "$1")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/'''?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
const numOf = (s) => {
  const m = String(s ?? "").match(/-?[0-9.]+/);
  return m ? parseFloat(m[0]) : null;
};

// Parse the wiki's "attributes" table by zipping header labels → data-row cells.
// Works across troops / buildings / spells (columns differ per type).
function parseAttributes(t, type) {
  const out = { type, rarity: null, elixir: null, hitSpeed: null, targets: null, flying: false, count: null, attributes: {} };
  const rarity = t.match(/\{\{Rarity\|(\w+)\}\}/);
  if (rarity) out.rarity = rarity[1];
  const cost = t.match(/\{\{Card Infobox\|Cost=([0-9]+)/);
  if (cost) out.elixir = parseInt(cost[1], 10);

  const ti = t.indexOf("unit-attributes-table");
  if (ti >= 0) {
    const seg = t.slice(ti, ti + 2500);
    const headers = [...seg.matchAll(/!\s*scope="col"\s*\|\s*([^\n<{|]+)/g)].map((m) => m[1].trim());
    const rowMatch = seg.match(/\|-\s*\n(\|[^\n]+)/); // first data row after a |-
    if (rowMatch && headers.length) {
      const cells = rowMatch[1].split("||").map(cleanCell);
      const attr = {};
      headers.forEach((h, i) => { if (cells[i] !== undefined) attr[h] = cells[i]; });
      out.attributes = attr;
      out.hitSpeed = numOf(attr["Hit Speed"]);
      out.firstHitSpeed = numOf(attr["First Hit Speed"]);
      out.deployTime = attr["Deploy Time"] || null;
      out.speed = attr["Speed"] || null;         // e.g. "Slow (45)"
      out.range = attr["Range"] || null;         // e.g. "Melee: Medium (1.2)"
      out.lifetime = attr["Lifetime"] || attr["Life Time"] || null;
      out.targets = attr["Target"] || out.targets;
      out.flying = /Air/i.test(attr["Transport"] || "");
      if (attr["Count"]) out.count = parseInt(String(attr["Count"]).replace(/\D/g, ""), 10) || null;
      if (!out.elixir && attr["Cost"]) out.elixir = parseInt(String(attr["Cost"]).replace(/\D/g, ""), 10) || null;
    }
  }
  return out;
}

function parseUnits(t) {
  // Collect every hp / dmg vardefine. Simple cards use hp_11 + dmg_11.
  // Multi-unit cards use prefixed vars (mite_hp_11, cage_hp_11, ...).
  const hp = {};
  const dmg = {};
  const re = /vardefine:\s*([\w]*?)(hp|dmg)(?:_11|_base)?\s*\|\s*([0-9]+)/g;
  let m;
  while ((m = re.exec(t))) {
    const key = (m[1] || "main").replace(/_$/, "") || "main";
    const val = parseInt(m[3], 10);
    if (m[2] === "hp") hp[key] = val;
    else dmg[key] = val;
  }
  const units = [];
  for (const key of Object.keys(hp)) {
    units.push({ unit: key === "main" ? null : key, hp: hp[key], damage: dmg[key] ?? dmg.main ?? null });
  }
  return units;
}

async function fetchCard(name, type) {
  const t = await wikitext(name);
  const attr = parseAttributes(t, type);
  const units = parseUnits(t);
  if (units.length === 0) return null; // champions / pages without the standard table
  return { name, ...attr, units };
}

async function run() {
  const troops = await categoryMembers("Troop_Cards");
  const buildings = await categoryMembers("Building_Cards");
  const jobs = [
    ...troops.map((n) => [n, "Troop"]),
    ...buildings.map((n) => [n, "Building"]),
  ];
  const cards = [];
  for (const [name, type] of jobs) {
    try {
      const c = await fetchCard(name, type);
      if (c) cards.push(c);
      else console.warn("skip (no stats):", name);
    } catch (e) {
      console.warn("err:", name, e.message);
    }
  }
  const payload = { fetchedAt: new Date().toISOString(), scaling: "value = base_L11 * 1.1^(level-11)", cards };
  writeFileSync(join(__dirname, "..", "data", "cards.json"), JSON.stringify(payload, null, 2));
  console.log(`wrote ${cards.length} cards`);
}

run();
