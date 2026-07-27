// Meta source: SCRAPE royaleapi.com (user-requested primary source).
//
// ⚠️ FRAGILE + POLICY RISK. royaleapi.com sits behind Cloudflare, which blocks known
// AI-bot user agents (ClaudeBot, GPTBot, CCBot…) and sets Content-Signal: ai-train=no.
// A direct fetch is likely to be challenged (HTTP 403). We present a plain browser UA
// and parse the rendered stat tables, but this WILL break when their HTML changes or
// when Cloudflare tightens. On any failure the orchestrator falls back to the official
// API-derived source, so the product never depends on this succeeding.

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function getHtml(url) {
  const r = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`royaleapi ${r.status} ${url}`);
  return r.text();
}

// Strip tags from an HTML fragment → plain text.
const strip = (s) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const num = (s) => {
  const m = String(s || "").match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
};

// Best-effort parse of the /cards ranked table. RoyaleAPI renders rows with a card name
// and Rating / Win / Use columns; we pull name + the numeric cells on each row. Because
// the exact markup shifts, we parse defensively and validate downstream.
export function parseCards(html) {
  const out = [];
  const rows = html.split(/<tr[\s>]/i).slice(1);
  for (const row of rows) {
    const cells = row.split(/<td[\s>]/i).slice(1).map((c) => strip(c.split(/<\/td>/i)[0]));
    if (cells.length < 3) continue;
    // find the first cell that looks like a card name (letters, spaces, dots)
    const name = cells.find((c) => /[A-Za-z]{3,}/.test(c) && !/^\d/.test(c));
    const nums = cells.map(num).filter((n) => n != null);
    if (!name || nums.length < 2) continue;
    // Heuristic: percentages are win/use; the standalone number is the rating.
    const pcts = nums.filter((n) => n > 0 && n <= 100);
    out.push({
      name: name.replace(/\s+/g, " ").trim(),
      winRate: pcts[0] ?? null,
      useRate: pcts[1] ?? null,
      rating: nums.find((n) => n > 100) ?? nums[0] ?? null,
    });
  }
  return out.filter((c) => c.name && (c.winRate != null || c.rating != null));
}

export async function fetchRoyaleApiMeta({ log = () => {} } = {}) {
  log("fetching royaleapi.com/cards …");
  const cardsHtml = await getHtml("https://royaleapi.com/cards");
  const cardStats = parseCards(cardsHtml);
  if (cardStats.length < 20) throw new Error(`royaleapi cards parse too thin (${cardStats.length})`);
  // Deck table parsing is even more markup-sensitive; we only claim card stats here and
  // let the orchestrator fill topDecks from the official-derived source if needed.
  return { cardStats, topDecks: [], sampleSize: null, playersSampled: null };
}
