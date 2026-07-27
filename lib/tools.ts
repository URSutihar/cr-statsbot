// OpenAI/Groq-style tool definitions + dispatcher.
import { getCardStats, oneShotTargets, oneShotDifference, filterCards, searchCards, cardInteraction } from "@/lib/compute";
import { clashQuery, ENDPOINTS, ClashError, fetchPlayerCollection } from "@/lib/clashapi";
import { listArchetypes, getArchetype, cardRole, getMeta, loreLookup, deckMatchups } from "@/lib/knowledge";
import { buildDeck } from "@/lib/deckbuilder";

export const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_card_stats",
      description:
        "Exact stats for one card (troop, building, spell, tower troop, or champion) at a given level: hitpoints, damage per hit, DPS, hit speed, first-hit speed, deploy time, movement speed, range, radius, duration, lifetime, elixir, targets, transport, flying, count, arena, releaseDate, crownTowerDamage (spells deal reduced damage to crown towers — always use this value for tower-damage questions), abilityCost, evolves/heroForm flags, and a `special` object holding the card's unique mechanic verbatim from the wiki (champion Ability fields, Ronin's Parry, Boss Bandit's Dash, Dagger Duchess's daggers, etc.). Use for any card-detail question. NOTE: troop mass/weight and building collision (hitbox) radius are not published by the data source and are not available.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Card name, e.g. 'Pekka', 'Musketeer'." },
          level: { type: "integer", description: "Card level 1-16. Default 11.", minimum: 1, maximum: 16 },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "one_shot_targets",
      description: "Every card/unit a given attacker kills in a single hit at a level (respects flying/ground reach). The attacker can be a spell (e.g. 'what does Fireball kill?').",
      parameters: {
        type: "object",
        properties: {
          attacker: { type: "string" },
          level: { type: "integer", minimum: 1, maximum: 16 },
        },
        required: ["attacker"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "one_shot_difference",
      description:
        "Cards that attacker_a one-shots but attacker_b cannot, at a level. Use for 'what can X one-shot that Y can't'.",
      parameters: {
        type: "object",
        properties: {
          attacker_a: { type: "string" },
          attacker_b: { type: "string" },
          level: { type: "integer", minimum: 1, maximum: 16 },
        },
        required: ["attacker_a", "attacker_b"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "card_interaction",
      description:
        "Head-to-head math between TWO cards at a level: how many hits and how long each needs to kill the other, who wins the raw 1v1, whether attacks even reach (air/ground), and who outranges whom. Use for 'does X kill Y', 'X vs Y', 'can X survive Y', 'who wins Prince vs Mini Pekka', 'how many hits for X to kill Y'. Deterministic — always prefer this over reasoning about a matchup yourself.",
      parameters: {
        type: "object",
        properties: {
          card_a: { type: "string", description: "First card, e.g. 'Prince'." },
          card_b: { type: "string", description: "Second card, e.g. 'Mini P.E.K.K.A.'." },
          level: { type: "integer", minimum: 1, maximum: 16, description: "Card level 1-16. Default 11." },
        },
        required: ["card_a", "card_b"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "filter_cards",
      description:
        "Count/list cards by property. Use for 'how many flying cards', 'list all epics', 'buildings under 4 elixir', etc. Combine filters as needed.",
      parameters: {
        type: "object",
        properties: {
          flying: { type: "boolean", description: "true = the unit itself flies" },
          type: { type: "string", enum: ["Troop", "Building", "Spell", "Tower Troop"] },
          rarity: { type: "string", enum: ["Common", "Rare", "Epic", "Legendary", "Champion"] },
          hitsAir: { type: "boolean", description: "true = can attack air targets" },
          minElixir: { type: "integer" },
          maxElixir: { type: "integer" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_cards",
      description: "Find card names matching a substring. Use to check spelling or confirm a card exists.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },

  // ---- Strategy / meta / lore knowledge (grounded, from curated + derived data) ----
  {
    type: "function",
    function: {
      name: "list_archetypes",
      description:
        "List the core Clash Royale deck archetypes (Beatdown, Control, Cycle, Siege, Bridge Spam, Bait, Hybrid) with a one-line definition each, plus the universal deck-building rules. Use for 'what are the playstyles / deck types', or before building a deck.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_archetype",
      description:
        "Deep info on ONE archetype: definition, game plan, what it beats and loses to, example win conditions, skill level and elixir feel. Use for 'what is bridge spam', 'how does beatdown work', 'how do I play/beat control'.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "beatdown, control, cycle, siege, bridge spam, bait, or hybrid." } },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "card_role",
      description:
        "A card's strategic profile: its role (win condition, tank, support, splash, spell, building, cycle…), what it synergizes with, what counters it and what it counters, its current meta use/win rate, and wiki strategy notes. Use for 'how do I use/counter X', 'is X a win condition', 'what pairs with X'. (For raw numeric stats use get_card_stats instead.)",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Card name, e.g. 'Hog Rider'." } },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_meta",
      description:
        "Current meta from real top-ranked (Path of Legend) play: either the best-rated CARDS or the most-used top DECKS (filterable by archetype or a win-condition card). Always returns an 'asOf' date — state it, and note the meta shifts with balance changes. Use for 'best deck right now', 'what's strong in the meta', 'top cards', 'best <archetype> deck'.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["cards", "decks"], description: "'decks' (default) for top decks, 'cards' for card ratings." },
          archetype: { type: "string", description: "Filter decks to an archetype (beatdown, cycle, …)." },
          winCondition: { type: "string", description: "Filter decks that run this win-condition card." },
          limit: { type: "integer", minimum: 1, maximum: 25, description: "How many rows (default 10)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "build_deck",
      description:
        "Assemble a complete, template-valid 8-card deck (win condition + air defense + splash + spells + defensive anchor + cycle) using real cards, preferring high-meta cards. Returns the 8 cards with roles, average elixir, which requirements are met, and the archetype game plan. Use for 'build me a deck', 'make a <archetype>/<win condition> deck', 'give me a deck around X'.",
      parameters: {
        type: "object",
        properties: {
          winCondition: { type: "string", description: "Anchor card, e.g. 'Hog Rider', 'X-Bow'." },
          archetype: { type: "string", description: "Target archetype, e.g. 'cycle', 'beatdown'." },
          mustInclude: { type: "array", items: { type: "string" }, description: "Cards that must be in the deck." },
          maxAvgElixir: { type: "number", description: "Cap on average elixir (e.g. 3.0 for a cycle deck)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deck_matchups",
      description:
        "Identify a deck (by its 8 cards or a known deck name) and return its NAME, archetype, and REAL deck-specific good/tough matchups. Use for 'what is this deck called', 'what are the bad/good matchups for my deck', 'what beats <deck>'. Prefer this over guessing matchups from an archetype — it returns curated deck-specific data (e.g. 2.6 Hog beats siege but struggles vs LavaLoon). Pass the player's cards when they ask about 'my deck'.",
      parameters: {
        type: "object",
        properties: {
          cards: { type: "array", items: { type: "string" }, description: "The deck's cards (ideally all 8)." },
          name: { type: "string", description: "A known deck name, e.g. '2.6 Hog', 'Log Bait', 'LavaLoon'." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lore_lookup",
      description:
        "Clash Royale / Supercell lore and game concepts: the King & Princess Towers, Arenas, Champions, Evolutions, Clans & Clan Wars, ladder vs Path of Legends, the shared Clash universe. Use for 'who is / what is', backstory, and how-the-game-works lore questions. Call with no topic to list available topics.",
      parameters: {
        type: "object",
        properties: { topic: { type: "string", description: "e.g. 'champions', 'arenas', 'the king', 'evolutions'." } },
      },
    },
  },

  // ---- Player card collection (levels normalized, unlocks/evolutions/champions) ----
  {
    type: "function",
    function: {
      name: "player_collection",
      description:
        "A player's full card COLLECTION with CORRECT real levels (1-16): how many cards are unlocked vs still locked (and which), how many are maxed, which Evolutions they own (and which are available but not yet evolved), their Champions (the hero-class cards) and Tower Troops with levels, and a full card→level map. Use for 'what cards do I have', 'which cards are unlocked/locked', 'what's my card levels', 'what evolutions/champions do I have', 'what should I upgrade'. This returns properly-scaled levels — prefer it over clash_query for anything about a player's cards/levels/evolutions.",
      parameters: {
        type: "object",
        properties: { tag: { type: "string", description: "Player tag (with or without #)." } },
        required: ["tag"],
      },
    },
  },

  // ---- Live Clash Royale API — one generic tool for ANY endpoint ----
  {
    type: "function",
    function: {
      name: "clash_query",
      description:
        "Fetch live Clash Royale data from any official API endpoint. Two-step pattern: call once WITHOUT `fields` to get `available_fields` (the exact paths that endpoint offers) plus a scalar preview, then call again WITH `fields` listing the dot-paths you need for the user's question (arrays use [] — e.g. 'items[].name', 'badges[].name', 'leagueStatistics.bestSeason.trophies', 'cards[].name'). If the preview already answers the question, you don't need a second call. Always request only the fields the question needs.\n\nEndpoints:\n" +
        Object.entries(ENDPOINTS).map(([k, v]) => `• ${k}${v.need ? ` (needs ${v.need})` : ""}: ${v.note}`).join("\n"),
      parameters: {
        type: "object",
        properties: {
          endpoint: { type: "string", description: `One of: ${Object.keys(ENDPOINTS).join(", ")}` },
          tag: { type: "string", description: "Player or clan tag (with or without #), for endpoints that need one." },
          name: { type: "string", description: "Search term, for *_search endpoints." },
          locationId: { type: "string", description: "'global' or numeric location id, for rankings_*/location/pathoflegend_players." },
          seasonId: { type: "string", description: "Season id (e.g. '2024-01'), for season*/pathoflegend_season_rankings." },
          leaderboardId: { type: "string", description: "Leaderboard id (from the leaderboards list), for the leaderboard endpoint." },
          fields: { type: ["array", "string"], items: { type: "string" }, description: "Dot-path field selectors to return, as an array of strings (a single comma-separated string is also accepted). Omit on the first call to discover available fields." },
          limit: { type: "integer", minimum: 1, maximum: 100, description: "For list endpoints (rankings, leaderboards, searches): how many rows to fetch. Default 25. Raise it when the question needs more (e.g. a full clan ranking or 'top 50'); keep it small otherwise to avoid large payloads." },
        },
        required: ["endpoint"],
      },
    },
  },
] as const;

type Args = Record<string, unknown>;
const lvl = (a: Args) => (typeof a.level === "number" ? a.level : 11);
const str = (v: unknown) => (typeof v === "string" ? v : "");

// Local (card-stat) tools compute instantly; CR tools hit the live API and may error.
export async function dispatchTool(name: string, args: Args): Promise<unknown> {
  try {
    switch (name) {
      // --- local card compute ---
      case "get_card_stats":
        return getCardStats(str(args.name), lvl(args));
      case "one_shot_targets":
        return oneShotTargets(str(args.attacker), lvl(args));
      case "one_shot_difference":
        return oneShotDifference(str(args.attacker_a), str(args.attacker_b), lvl(args));
      case "card_interaction":
        return cardInteraction(str(args.card_a), str(args.card_b), lvl(args));
      case "filter_cards":
        return filterCards(args as Parameters<typeof filterCards>[0]);
      case "search_cards":
        return searchCards(str(args.query));

      // --- strategy / meta / lore knowledge (grounded) ---
      case "list_archetypes":
        return listArchetypes();
      case "get_archetype":
        return getArchetype(str(args.name));
      case "card_role":
        return cardRole(str(args.name));
      case "get_meta":
        return getMeta(args as Parameters<typeof getMeta>[0]);
      case "build_deck":
        return buildDeck(args as Parameters<typeof buildDeck>[0]);
      case "deck_matchups":
        return deckMatchups(args as Parameters<typeof deckMatchups>[0]);
      case "lore_lookup":
        return loreLookup(str(args.topic));

      // --- player collection (levels normalized) ---
      case "player_collection":
        return await fetchPlayerCollection(str(args.tag));

      // --- live Clash Royale API (generic, model-projected) ---
      case "clash_query":
        return await clashQuery(args);

      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (e) {
    // Return the error to the model as data so it can respond gracefully.
    if (e instanceof ClashError) return { error: e.message };
    return { error: "Tool failed." };
  }
}
