# ⚔️ Clash Royale Stats Bot

A small chatbot that answers Clash Royale card-stat questions (HP, DPS, hit speed,
one-shot math, matchups) using **current** data — not the model's stale memory.

## How it stays correct

A plain LLM will confidently give outdated stats (the game rebalances constantly).
So the bot is **grounded**: `scripts/fetch-cards.mjs` pulls live level-11 base stats
for every card from the Clash Royale Wiki into `data/cards.json`, and the API route
hands that whole table to the model on every request. The model only does the
arithmetic (levels scale as `base * 1.1^(level-11)`); it never sources numbers from
memory.

## Stack

- **Next.js** (App Router) — deploys to Vercel free tier in one click
- **Groq** free LLM API (`llama-3.3-70b-versatile`)
- **Upstash Redis** rate limiting (optional; in-memory fallback built in)

## Guardrails

- **Rate limit:** 10 requests / minute / IP (Upstash sliding window, or in-memory)
- **Input validation:** message length cap (600), history cap (12), type checks, JSON + payload-size limits
- **Prompt-injection resistance:** system prompt treats user text as data and refuses off-topic / rule-change requests
- **Scope lock:** answers Clash Royale only
- **Secrets server-side:** API key never reaches the browser
- **Security headers:** `nosniff`, `X-Frame-Options: DENY`, referrer + permissions policy

## Run locally

```bash
npm install
cp .env.example .env.local     # then paste your GROQ_API_KEY
npm run fetch-cards            # refresh data/cards.json (optional; a snapshot is committed)
npm run dev                    # http://localhost:3000
```

## Deploy to Vercel

1. Push this folder to a GitHub repo.
2. On [vercel.com](https://vercel.com), **New Project** → import the repo.
3. Add env var `GROQ_API_KEY` (and optionally the two `UPSTASH_*` vars).
4. Deploy. Done — you get a public URL.

## Refresh data

The game changes. Re-run `npm run fetch-cards` and redeploy to update stats.
To automate, add a Vercel Cron hitting a small revalidation route, or run the
script in CI on a schedule.

---
Data from the Clash Royale Wiki. Not affiliated with Supercell.
