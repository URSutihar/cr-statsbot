// Meta source: DERIVED from the official Clash Royale API (no scraping).
//
// Pulls the current top Path-of-Legend (ranked) players, reads each player's recent
// ranked battles, and aggregates the winning-side decks into card use-rate / win-rate
// and the most common decks. This is the robust default/fallback source: it only uses
// endpoints the app already calls, and it is 100% within the official API's terms.

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function crGet(base, token, path) {
  const r = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`CR ${r.status} ${path}`);
  return r.json();
}

const tagPath = (tag) => encodeURIComponent(tag.startsWith("#") ? tag : "#" + tag);

// Is this battle a ranked / Path-of-Legend 1v1 we should count?
function isRanked(b) {
  const mode = norm(b?.gameMode?.name);
  const type = norm(b?.type);
  return (
    type.includes("pathoflegend") ||
    type.includes("ranked") ||
    mode.includes("ranked") ||
    mode.includes("pathoflegend") ||
    mode.includes("ladder")
  );
}

// Given the knowledge roles map, find a deck's win condition + archetype guess.
function classify(cards, roles) {
  let winCon = null;
  for (const c of cards) {
    const role = roles?.[c]?.role || "";
    if (role.startsWith("win-condition")) {
      winCon = c;
      break;
    }
  }
  // crude archetype guess from the win condition + average cost handled by caller
  return winCon;
}

export async function fetchOfficialMeta({ base, token, knowledge, players = 40, log = () => {} }) {
  const roles = knowledge?.roles || {};

  // 1) top ranked players (global). Falls back to the global trophy board if PoL is empty.
  let top = [];
  try {
    const pol = await crGet(base, token, `/locations/global/pathoflegend/players?limit=${players}`);
    top = (pol.items || []).map((p) => p.tag).filter(Boolean);
  } catch (e) {
    log(`pathoflegend failed (${e.message}); trying trophy rankings`);
  }
  if (top.length === 0) {
    const rk = await crGet(base, token, `/locations/global/rankings/players?limit=${players}`);
    top = (rk.items || []).map((p) => p.tag).filter(Boolean);
  }
  if (top.length === 0) throw new Error("no top players available from official API");

  // 2) battlelogs → aggregate winning-side decks
  const cardGames = new Map(); // card -> games played (in a counted deck)
  const cardWins = new Map(); // card -> games won
  const deckGames = new Map(); // signature -> {cards, games, wins}
  let totalDecks = 0;

  // modest concurrency to stay under the API rate limit
  const CONC = 6;
  for (let i = 0; i < top.length; i += CONC) {
    const batch = top.slice(i, i + CONC);
    const logs = await Promise.all(
      batch.map((tag) => crGet(base, token, `/players/${tagPath(tag)}/battlelog`).catch(() => null))
    );
    for (const bl of logs) {
      if (!Array.isArray(bl)) continue;
      for (const b of bl) {
        if (!isRanked(b)) continue;
        const me = b?.team?.[0];
        const opp = b?.opponent?.[0];
        if (!me || !Array.isArray(me.cards) || me.cards.length < 8) continue;
        const names = me.cards.map((c) => c.name).filter(Boolean);
        if (names.length < 8) continue;
        const won = Number(me.crowns || 0) > Number(opp?.crowns || 0);
        totalDecks++;

        const uniq = [...new Set(names)];
        for (const n of uniq) {
          cardGames.set(n, (cardGames.get(n) || 0) + 1);
          if (won) cardWins.set(n, (cardWins.get(n) || 0) + 1);
        }
        const sig = [...names].sort().join("|");
        const d = deckGames.get(sig) || { cards: names.slice(0, 8), games: 0, wins: 0 };
        d.games++;
        if (won) d.wins++;
        deckGames.set(sig, d);
      }
    }
    log(`processed ${Math.min(i + CONC, top.length)}/${top.length} players, ${totalDecks} decks so far`);
  }

  if (totalDecks < 20) throw new Error(`too few ranked decks aggregated (${totalDecks})`);

  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);

  // Bayesian shrink: pull low-sample win rates toward 50% so a card seen 6 times at 100%
  // doesn't outrank a staple seen 500 times at 68%. PRIOR games at a 0.5 win prior.
  const PRIOR = 15;
  const cardStats = [...cardGames.entries()]
    .map(([name, games]) => {
      const wins = cardWins.get(name) || 0;
      const useRate = pct(games, totalDecks);
      const winRate = pct(wins, games); // raw, for display
      const adjWin = (wins + PRIOR * 0.5) / (games + PRIOR); // shrunk, for ranking
      // rating: shrunk win-rate anchored at 50, nudged by usage (popular AND winning = highest).
      const rating = Math.round(((adjWin - 0.5) * 200 + Math.min(useRate, 60) / 2) * 10) / 10;
      return { name, useRate, winRate, rating, games };
    })
    .filter((c) => c.games >= 5)
    .sort((a, b) => b.rating - a.rating);

  const topDecks = [...deckGames.values()]
    .filter((d) => d.games >= 2)
    .map((d) => ({
      cards: d.cards,
      winCondition: classify(d.cards, roles),
      winRate: pct(d.wins, d.games),
      useRate: pct(d.games, totalDecks),
      games: d.games,
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate)
    .slice(0, 25);

  return { cardStats, topDecks, sampleSize: totalDecks, playersSampled: top.length };
}
