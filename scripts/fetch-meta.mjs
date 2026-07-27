// Generates data/meta.json — the current-meta source of truth.
//
// Source strategy (user-chosen primary = RoyaleAPI scrape, robust fallback = official API):
//   1. Try the RoyaleAPI scrape for card ratings (fragile; Cloudflare/ai-train=no — see
//      lib/meta-sources/royaleapi.mjs). If it yields good card stats, use them.
//   2. Always compute the official-API-derived aggregate (top Path-of-Legend players'
//      battlelogs). Use it for topDecks, and for cardStats whenever the scrape failed.
//   3. Refuse to overwrite data/meta.json unless the result passes a sanity check.
//
// Run:  node scripts/fetch-meta.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { fetchOfficialMeta } from "../lib/meta-sources/official.mjs";
import { fetchRoyaleApiMeta } from "../lib/meta-sources/royaleapi.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

// Minimal .env.local loader (standalone node scripts don't get Next's env injection).
function loadEnv() {
  try {
    const txt = readFileSync(join(root, ".env.local"), "utf8");
    for (const line of txt.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    /* no .env.local — rely on real env (CI) */
  }
}
loadEnv();

const knowledge = JSON.parse(readFileSync(join(root, "data", "knowledge.json"), "utf8"));
const cards = JSON.parse(readFileSync(join(root, "data", "cards.json"), "utf8")).cards;
const elixirOf = new Map(cards.map((c) => [c.name, c.elixir]));
const roles = knowledge.roles || {};

// Tag a deck with an archetype from its win condition + average elixir.
function archetypeOf(deckCards, winCondition) {
  const avg =
    deckCards.reduce((s, n) => s + (elixirOf.get(n) || 0), 0) / (deckCards.length || 1);
  const wc = winCondition || "";
  if (["X-Bow", "Mortar"].includes(wc)) return "siege";
  if (["Golem", "Lava Hound", "Giant", "Electro Giant", "Goblin Giant", "Elixir Golem"].includes(wc))
    return "beatdown";
  const baitCards = ["Goblin Barrel", "Princess", "Skeleton Army", "Goblin Gang", "Dart Goblin", "Rascals"];
  if (deckCards.filter((n) => baitCards.includes(n)).length >= 3) return "bait";
  if (avg <= 3.1) return "cycle";
  if (["Battle Ram", "Ram Rider", "Elite Barbarians", "Mega Knight", "Bandit", "Royal Ghost"].includes(wc))
    return "bridge-spam";
  if (["Miner", "Graveyard", "Hog Rider"].includes(wc) && avg <= 3.6) return "control";
  return "hybrid";
}

async function run() {
  const base = process.env.CR_API_BASE || "https://proxy.royaleapi.dev/v1";
  const token = process.env.CR_API_TOKEN;
  const log = (m) => console.log("  ·", m);

  // Official-derived is the backbone (topDecks + fallback cardStats).
  let official = null;
  if (token) {
    try {
      official = await fetchOfficialMeta({ base, token, knowledge, log });
      console.log(`official-derived: ${official.cardStats.length} cards, ${official.topDecks.length} decks from ${official.sampleSize} ranked decks`);
    } catch (e) {
      console.warn("official-derived source failed:", e.message);
    }
  } else {
    console.warn("no CR_API_TOKEN — skipping official-derived source");
  }

  // RoyaleAPI scrape (user's chosen primary for card ratings).
  let scraped = null;
  try {
    scraped = await fetchRoyaleApiMeta({ log });
    console.log(`royaleapi scrape: ${scraped.cardStats.length} card rows`);
  } catch (e) {
    console.warn("royaleapi scrape failed (expected behind Cloudflare):", e.message);
  }

  // Merge: prefer scraped cardStats when present & healthy; always use official topDecks.
  const useScraped = scraped && scraped.cardStats.length >= 40;
  const cardStats = useScraped ? scraped.cardStats : official?.cardStats || [];
  const topDecks = (official?.topDecks || []).map((d) => ({
    ...d,
    avgElixir:
      Math.round((d.cards.reduce((s, n) => s + (elixirOf.get(n) || 0), 0) / (d.cards.length || 1)) * 10) / 10,
    archetype: archetypeOf(d.cards, d.winCondition),
  }));

  const source = [useScraped ? "royaleapi.com (scraped card ratings)" : null, official ? "official CR API (Path-of-Legend battlelogs)" : null]
    .filter(Boolean)
    .join(" + ") || "none";

  // Sanity: don't overwrite with junk.
  const problems = [];
  if (cardStats.length < 30) problems.push(`only ${cardStats.length} card stats`);
  if (topDecks.length < 5 && !useScraped) problems.push(`only ${topDecks.length} top decks`);
  if (problems.length) {
    console.error("SANITY CHECK FAILED — not writing meta.json:");
    for (const p of problems) console.error("  -", p);
    process.exit(1);
  }

  const payload = {
    version: 1,
    fetchedAt: new Date().toISOString(),
    source,
    sampleSize: official?.sampleSize ?? null,
    playersSampled: official?.playersSampled ?? null,
    note: "Card stats and decks reflect top ranked play at fetch time; the meta shifts with balance changes.",
    cardStats: cardStats.slice(0, 120),
    topDecks,
  };
  writeFileSync(join(root, "data", "meta.json"), JSON.stringify(payload, null, 2));
  console.log(`wrote meta.json — source: ${source}; ${payload.cardStats.length} cards, ${topDecks.length} decks`);
}

run().catch((e) => {
  console.error("fetch-meta failed:", e.message);
  process.exit(1);
});
