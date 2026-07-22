// OpenAI/Groq-style tool definitions + dispatcher.
import { getCardStats, oneShotTargets, oneShotDifference, filterCards, searchCards } from "@/lib/compute";
import { clashQuery, ENDPOINTS, ClashError } from "@/lib/clashapi";

export const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_card_stats",
      description:
        "Exact stats for one card at a given level: hitpoints, damage per hit, DPS, hit speed, first-hit speed, deploy time, movement speed, range, lifetime, elixir, targets, flying, count. Use for any 'how much HP/damage/DPS/speed/range' question.",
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
      description: "Every card/unit a given attacker kills in a single hit at a level (respects flying/ground reach).",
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
      name: "filter_cards",
      description:
        "Count/list cards by property. Use for 'how many flying cards', 'list all epics', 'buildings under 4 elixir', etc. Combine filters as needed.",
      parameters: {
        type: "object",
        properties: {
          flying: { type: "boolean", description: "true = the unit itself flies" },
          type: { type: "string", enum: ["Troop", "Building"] },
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
          fields: { type: "array", items: { type: "string" }, description: "Dot-path field selectors to return. Omit on the first call to discover available fields." },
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
      case "filter_cards":
        return filterCards(args as Parameters<typeof filterCards>[0]);
      case "search_cards":
        return searchCards(str(args.query));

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
