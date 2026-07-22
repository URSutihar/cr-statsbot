// Official Clash Royale API client (server-side only — token must never reach the browser).
//
// IP LOCK: CR API keys are bound to fixed IPs. Serverless (Vercel) has no stable egress IP,
// so we call through the RoyaleAPI fixed-IP proxy by default and whitelist the proxy IP
// (45.79.218.79) in the CR key.
//   - CR_API_BASE   default https://proxy.royaleapi.dev/v1  (or https://api.clashroyale.com/v1 on a fixed IP)
//   - CR_API_TOKEN  the JWT from developer.clashroyale.com

const BASE = process.env.CR_API_BASE || "https://proxy.royaleapi.dev/v1";
const VALID_TAG = /^[0289PYLQGRJCUV]{3,12}$/;

export class ClashError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// "#2pp0", "2PP O" → canonical "2PP0" (no #). Works for player AND clan tags (same charset).
export function normalizeTag(raw: string): string | null {
  const t = raw.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0");
  return VALID_TAG.test(t) ? t : null;
}

const tagPath = (tag: string) => encodeURIComponent("#" + tag);

// Core GET. Every CR endpoint is a GET; this is the single choke point for auth + errors.
export async function crGet(path: string): Promise<unknown> {
  const token = process.env.CR_API_TOKEN;
  if (!token) throw new ClashError(500, "Server missing CR_API_TOKEN.");
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ClashError(504, "Clash Royale API timed out.");
  }
  if (res.status === 404) throw new ClashError(404, "Not found.");
  if (res.status === 403) throw new ClashError(502, "CR API rejected the key (token/IP).");
  if (res.status === 429) throw new ClashError(429, "Clash Royale API rate limit hit.");
  if (res.status === 503) throw new ClashError(503, "Clash Royale API under maintenance.");
  if (!res.ok) throw new ClashError(502, `Clash Royale API error (${res.status}).`);
  return res.json();
}

// --- typed helpers (small return shapes so tool results don't blow up the context) ---

export type PlayerProfile = {
  tag: string; name: string; kingLevel: number; trophies: number; bestTrophies: number;
  wins: number; losses: number; arena: string | null; clan: string | null;
  favoriteCard: string | null; deck: { name: string; level: number; maxLevel: number }[];
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function fetchPlayer(tagInput: string): Promise<PlayerProfile> {
  const tag = normalizeTag(tagInput);
  if (!tag) throw new ClashError(400, "That doesn't look like a valid player tag.");
  const p: any = await crGet(`/players/${tagPath(tag)}`);
  return {
    tag: p.tag, name: p.name, kingLevel: p.expLevel, trophies: p.trophies,
    bestTrophies: p.bestTrophies, wins: p.wins, losses: p.losses,
    arena: p.arena?.name ?? null, clan: p.clan?.name ?? null,
    favoriteCard: p.currentFavouriteCard?.name ?? null,
    deck: Array.isArray(p.currentDeck)
      ? p.currentDeck.map((c: any) => ({ name: c.name, level: c.level, maxLevel: c.maxLevel }))
      : [],
  };
}

function reqTag(v: unknown): string {
  const t = typeof v === "string" ? normalizeTag(v) : null;
  if (!t) throw new ClashError(400, "This endpoint needs a valid tag.");
  return t;
}
function reqName(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new ClashError(400, "This endpoint needs a name.");
  return encodeURIComponent(v.trim());
}
function loc(v: unknown): string {
  const s = String(v ?? "global");
  return /^[a-zA-Z0-9]+$/.test(s) ? s : "global";
}
// Validate an id path segment (season ids like "2022-04", numeric leaderboard ids).
function idSeg(v: unknown, label: string): string {
  const s = String(v ?? "").trim();
  if (!/^[a-zA-Z0-9-]{1,24}$/.test(s)) throw new ClashError(400, `This endpoint needs ${label}.`);
  return s;
}

// The full public surface. The model names an endpoint; we build the path.
type Ep = { need?: "tag" | "name" | "seasonId" | "leaderboardId"; path: (a: QueryArgs) => string; note: string };
export const ENDPOINTS: Record<string, Ep> = {
  player: { need: "tag", path: (a) => `/players/${tagPath(reqTag(a.tag))}`, note: "Full player profile: name, expLevel, trophies, bestTrophies, wins, losses, battleCount, threeCrownWins, challenge/tournament stats, role, donations, clan{tag,name,badgeId}, arena{name}, leagueStatistics{currentSeason,bestSeason,previousSeason}, badges[], achievements[], cards[] (every card + level+count+starLevel+evolutionLevel), currentDeck[], currentFavouriteCard, starPoints, expPoints, totalExpPoints." },
  player_battlelog: { need: "tag", path: (a) => `/players/${tagPath(reqTag(a.tag))}/battlelog`, note: "Recent battles → items[] (items[0] = most recent). Each: type, battleTime, gameMode.name, arena.name, team[]{name,tag,crowns,startingTrophies,trophyChange,clan,cards[]{name,level},supportCards[]}, opponent[]{same}. THE PLAYER'S DECK that battle = items[0].team[0].cards[].name; THEIR OPPONENT'S DECK = items[0].opponent[0].cards[].name. Field paths support numeric index, e.g. items[0]." },
  player_upcoming_chests: { need: "tag", path: (a) => `/players/${tagPath(reqTag(a.tag))}/upcomingchests`, note: "items[]{index,name} — chest order." },
  clan: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}`, note: "Clan: name, description, type, badgeId, clanScore, clanWarTrophies, requiredTrophies, members, donationsPerWeek, location{name,isCountry}, memberList[]." },
  clan_members: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}/members`, note: "items[]{name,tag,role,expLevel,trophies,clanRank,previousClanRank,donations,donationsReceived,lastSeen}." },
  clan_current_war: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}/currentwar`, note: "Legacy clan war state, participants[], clan standing." },
  clan_war_log: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}/warlog`, note: "items[] past wars with standings and participants." },
  clan_river_race: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}/currentriverrace`, note: "state, clan{name,fame,repairPoints,participants[]}, clans[] standings, periodType." },
  clan_river_race_log: { need: "tag", path: (a) => `/clans/${tagPath(reqTag(a.tag))}/riverracelog`, note: "items[] past river races (seasonId, standings[])." },
  clan_search: { need: "name", path: (a) => `/clans?name=${reqName(a.name)}&limit=15`, note: "items[]{tag,name,type,clanScore,badgeId,requiredTrophies,members,location}." },
  cards: { path: () => `/cards`, note: "items[]{name,id,maxLevel,elixirCost,rarity,iconUrls} — official card index (thin; use local card tools for combat stats)." },
  tournament: { need: "tag", path: (a) => `/tournaments/${tagPath(reqTag(a.tag))}`, note: "Tournament: name, status, capacity, maxCapacity, levelCap, createdTime, startedTime, membersList[]." },
  tournament_search: { need: "name", path: (a) => `/tournaments?name=${reqName(a.name)}&limit=15`, note: "items[] open tournaments matching name." },
  locations: { path: () => `/locations`, note: "items[]{id,name,isCountry,countryCode} — location ids for rankings." },
  location: { path: (a) => `/locations/${loc(a.locationId)}`, note: "Single location details (needs numeric locationId)." },
  rankings_players: { path: (a) => `/locations/${loc(a.locationId)}/rankings/players?limit=25`, note: "items[]{rank,name,tag,expLevel,trophies,clan}. locationId must be 'global' or a COUNTRY id (region/continent ids 404). Global trophy board is often empty now — prefer pathoflegend_players for the current ranked ladder." },
  rankings_clans: { path: (a) => `/locations/${loc(a.locationId)}/rankings/clans?limit=25`, note: "items[]{rank,name,tag,clanScore,members,location}." },
  rankings_clanwars: { path: (a) => `/locations/${loc(a.locationId)}/rankings/clanwars?limit=25`, note: "items[] clan war leaderboard for a location." },
  pathoflegend_players: { path: (a) => `/locations/${loc(a.locationId)}/pathoflegend/players?limit=25`, note: "Current Path of Legend (ranked) leaderboard. locationId must be 'global' (default) or a COUNTRY id — region/continent ids 404. items[]{rank,name,tag,expLevel,eloRating,clan{name}}." },
  pathoflegend_season_rankings: { need: "seasonId", path: (a) => `/locations/global/pathoflegend/${idSeg(a.seasonId, "seasonId")}/rankings/players?limit=25`, note: "Top global Path of Legend players for a given season (needs seasonId)." },
  seasons: { path: () => `/locations/global/seasons`, note: "items[]{id} — season ids like '2016-02'. Pass an id to season / season_rankings / pathoflegend_season_rankings." },
  seasons_v2: { path: () => `/locations/global/seasonsV2`, note: "items[]{code, uniqueId, endTime} — league seasons with more detail." },
  season: { need: "seasonId", path: (a) => `/locations/global/seasons/${idSeg(a.seasonId, "seasonId")}`, note: "A top-player league season (needs seasonId)." },
  season_rankings: { need: "seasonId", path: (a) => `/locations/global/seasons/${idSeg(a.seasonId, "seasonId")}/rankings/players?limit=25`, note: "Top global player rankings for a season (needs seasonId)." },
  global_tournament_rankings: { need: "tag", path: (a) => `/locations/global/rankings/tournaments/${tagPath(reqTag(a.tag))}`, note: "Global rankings for a specific global tournament (needs the tournament tag)." },
  global_tournaments: { path: () => `/globaltournaments`, note: "items[] currently running global tournaments." },
  events: { path: () => `/events`, note: "Current in-game events. Array → items[]{eventTag, title, description}." },
  leaderboards: { path: () => `/leaderboards`, note: "items[]{id (number), name (string|null)}. This response is small and complete — DO NOT re-discover; read the id you need directly, then call endpoint 'leaderboard' with leaderboardId=<that id>." },
  leaderboard: { need: "leaderboardId", path: (a) => `/leaderboard/${idSeg(a.leaderboardId, "leaderboardId")}?limit=25`, note: "Players on a leaderboard (needs leaderboardId from the leaderboards list). items[]{rank, name, tag, score, clan{tag,name,badgeId}}." },
};

export type QueryArgs = { endpoint?: string; tag?: unknown; name?: unknown; locationId?: unknown; seasonId?: unknown; leaderboardId?: unknown; fields?: unknown };

/* --- dynamic projection: the model chooses which fields survive --- */
function resolve(node: any, tokens: string[]): any {
  if (tokens.length === 0) return node;
  const t = tokens[0];
  const rest = tokens.slice(1);
  // Supports  key  |  key[]  (all, mapped)  |  key[N]  (index)  |  []/[N] (root array).
  const m = t.match(/^(.*)\[(\d*)\]$/);
  if (m) {
    const key = m[1];
    const arr = key ? node?.[key] : node;
    if (!Array.isArray(arr)) return undefined;
    if (m[2] === "") return arr.slice(0, 25).map((el) => resolve(el, rest)); // wildcard
    return resolve(arr[Number(m[2])], rest); // index
  }
  return resolve(node?.[t], rest);
}

function pickFields(obj: any, paths: string[]) {
  const out: Record<string, unknown> = {};
  for (const p of paths.slice(0, 40)) out[p] = resolve(obj, p.split("."));
  return out;
}

// Shallow map of what's available so the model can re-request exact paths it wants.
function describe(node: any, prefix: string, depth: number, out: string[]) {
  if (out.length > 120 || depth > 2 || node == null) return;
  if (Array.isArray(node)) {
    out.push(`${prefix}[] (array, ${node.length})`);
    if (node[0] && typeof node[0] === "object") describe(node[0], `${prefix}[]`, depth + 1, out);
    return;
  }
  if (typeof node === "object") {
    for (const k of Object.keys(node)) {
      const child = node[k];
      const p = prefix ? `${prefix}.${k}` : k;
      if (child == null || typeof child !== "object") out.push(p);
      else describe(child, p, depth + 1, out);
    }
  }
}

const CAP = 7000;

// Single generic entry point the model calls for ANY Clash Royale API data.
export async function clashQuery(args: QueryArgs) {
  const ep = typeof args.endpoint === "string" ? ENDPOINTS[args.endpoint] : undefined;
  if (!ep) return { error: `Unknown endpoint. Valid: ${Object.keys(ENDPOINTS).join(", ")}` };
  let path: string;
  try {
    path = ep.path(args);
  } catch (e) {
    return { error: e instanceof ClashError ? e.message : "Bad arguments." };
  }
  let data = await crGet(path);
  if (Array.isArray(data)) data = { items: data }; // uniform: arrays live under items[]

  const fields = Array.isArray(args.fields) ? (args.fields as unknown[]).filter((f) => typeof f === "string") as string[] : null;
  if (fields && fields.length) {
    const picked = pickFields(data, fields);
    const s = JSON.stringify(picked);
    return s.length > CAP ? { _note: "Result truncated — ask for fewer fields.", data: JSON.parse(s.slice(0, CAP - 40) + "\"}") } : picked;
  }

  // No fields requested → return available paths + a small scalar preview so the model can drill in.
  const available: string[] = [];
  describe(data, "", 0, available);
  const preview: Record<string, unknown> = {};
  for (const k of Object.keys(data as object)) {
    const v = (data as any)[k];
    if (v == null || typeof v !== "object") preview[k] = v;
    else if (Array.isArray(v)) preview[k] = `[array of ${v.length}]`;
  }
  return {
    _hint: "Re-call this tool with fields:[...] (dot paths, arrays use [] e.g. 'items[].name', 'badges[].name') to get exact values.",
    available_fields: available,
    preview,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
