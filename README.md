# ⚔️ Clash Royale Stats Bot

A Clash Royale **coach** chatbot. It answers card-stat questions for **every card in the
game** (troops, buildings, spells, tower troops and champions, including brand-new
releases like Ronin and each card's unique mechanic — champion abilities, parry,
dash, etc.), does one-shot/matchup math, explains **deck archetypes and card roles**,
**builds complete decks**, surfaces the **current meta** (best decks + card win/use
rates from real top-ranked play), covers game **lore**, and pulls live
player/clan/battle/leaderboard data — all using **current** data, not the model's
stale memory.

> Data note: troop mass/weight and building collision (hitbox) radius are not
> published by the wiki source, so they aren't available. Everything the wiki exposes
> (combat, timing, ability and per-level stats) is captured for all ~144 cards.

## How it stays correct

A plain LLM will confidently give outdated stats (the game rebalances constantly).
So the bot is **grounded** with tool calling:

- `scripts/fetch-cards.mjs` pulls live level-11 base stats for every card from the
  Clash Royale Wiki into `data/cards.json` (with sanity checks so a broken parse
  can never overwrite good data).
- The model answers stat questions by calling deterministic tools
  (`get_card_stats`, `one_shot_targets`, `one_shot_difference`, `filter_cards`) that
  compute exact values from that data — levels scale as `base * 1.1^(level-11)`,
  spells include reduced crown-tower damage.
- Live questions (players, clans, battles, rankings) go through a generic
  `clash_query` tool against the official Clash Royale API with model-driven field
  projection, so tool results stay small.
- Strategy is grounded too. `data/knowledge.json` is a curated corpus of the 7 core
  archetypes, every card's role, deck-building rules, synergies/counters and lore;
  `data/meta.json` is **derived** by `scripts/fetch-meta.mjs` from the battlelogs of
  the current top Path-of-Legend players (no scraping — the RoyaleAPI scrape is
  attempted first but falls back to this official-API aggregate). Tools
  `get_archetype` / `list_archetypes` / `card_role` / `get_meta` / `build_deck` /
  `lore_lookup` narrate only that data.
- The system prompt runs a **two-tier grounding contract**: any hard fact (a number,
  ranking, meta claim, or looked-up detail) must come from a tool call in that turn;
  strategic reasoning and coaching are the model's job but must build on the facts it
  actually retrieved — so it advises without hallucinating.
- Card stats come from the Clash Royale Wiki (clashroyale.fandom.com, CC-BY-SA);
  meta from the official Clash Royale API.

## Stack

- **Next.js** (App Router) — deploys to Vercel free tier in one click
- **Groq** free LLM API (`llama-3.3-70b-versatile`), or bring-your-own OpenAI/Groq key
- **Auth.js** Google sign-in (optional) + **Upstash Redis** chat history
- **Upstash Redis** rate limiting (in-memory fallback for local dev)

## Guardrails

- **Rate limits:** per-IP sliding window on every route that costs money — host-key
  chats (10/min), BYO-key chats + chat saves (30/min, still limited because they
  consume the host's CR API/Redis quota) — plus a **global daily budget** on the
  host LLM key (`GLOBAL_DAILY_LIMIT`, default 2000/day) as a circuit breaker.
- **Input validation:** message length cap (600), history cap (12), type checks,
  JSON + payload-size limits; client-supplied player context is sanitized (lengths
  capped, newlines stripped) before it touches the system prompt.
- **Time budget:** the tool-call loop tracks an overall deadline and bails out with
  a friendly error instead of being killed by the serverless timeout.
- **Prompt-injection resistance:** system prompt treats user text as data and
  refuses off-topic / rule-change requests.
- **Secrets server-side:** LLM + CR API keys never reach the browser; BYO keys are
  never logged or persisted.
- **Security headers:** CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, referrer +
  permissions policy.

## Run locally

```bash
npm install
cp .env.example .env.local     # then paste your GROQ_API_KEY
npm run fetch-cards            # refresh data/cards.json (optional; a snapshot is committed)
npm run dev                    # http://localhost:3000
```

## Checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # next lint
npm test            # vitest (compute math, validation, tag normalization)
npm run build
```

CI (GitHub Actions) runs all four on every push/PR, plus a weekly job that
refreshes `data/cards.json` from the wiki and opens a PR with the diff.

## Deploy to Vercel

1. Push this folder to a GitHub repo.
2. On [vercel.com](https://vercel.com), **New Project** → import the repo.
3. Add env var `GROQ_API_KEY` — and for production, the two `UPSTASH_*` vars
   (without them, rate limiting falls back to per-instance memory, which is
   ineffective on serverless) plus the `AUTH_*` vars for Google sign-in.
4. Deploy. Done — you get a public URL.

A `Dockerfile` is included for self-hosting elsewhere.

---
Unofficial fan project — not endorsed by Supercell ([Fan Content Policy](https://supercell.com/en/fan-content-policy/)).
Card stats from the [Clash Royale Wiki](https://clashroyale.fandom.com) (CC-BY-SA); player data via the official Clash Royale API.
