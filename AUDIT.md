# CR Statsbot — Production Readiness Audit

**Date:** 2026-07-22 · **Commit:** `8f6eb5a` · **Scope:** full stack (frontend, API, DB, security, LLM/agent, data pipeline, CI/CD, containerization, observability, legal)

**Verification performed:** full source read, `tsc --noEmit` (clean), `next build` (passes), `npm audit` (1 critical, 1 moderate), git history scan for leaked secrets (clean), dataset inspection.

**Severity legend:**
- 🔴 **Critical** — fix before deploying publicly
- 🟠 **High** — fix in the first week; real abuse or product-failure vector
- 🟡 **Medium** — fix soon; cost, reliability, or quality risk
- 🔵 **Low** — nice to have / polish

---

## Executive summary

This is a genuinely well-architected hobby project — far above the typical overnight build. The grounding architecture (LLM never states numbers from memory; deterministic tools compute everything), the injection-safe CR API path construction, and the server-side-only secret handling are all done right. TypeScript is strict and clean, the build passes, and no secrets are in git history.

The blockers are: an outdated Next.js with a critical advisory pile, a rate-limit bypass that lets bring-your-own-key users burn your Clash Royale API quota without limit, client-controlled text injected into the system prompt, and a dataset that is missing every spell card — which makes the most common category of question ("how much does Fireball do?") unanswerable by design. There is also zero CI, zero tests, and zero observability, which is normal for an overnight project but not for production.

**Verdict: deployable as a demo after the Critical + High items (~half a day of work). For sustained public traffic, also do the Medium items.**

---

## 1. Security

### ✅ What's good

- **No secrets in git.** `.env.local` is gitignored and absent from history (verified). `.env.example` is thorough and documents every variable, including the CR API IP-lock gotcha.
- **Provider URL allowlist** ([lib/providers.ts](lib/providers.ts)) — BYO keys can only be sent to hardcoded Groq/OpenAI endpoints. No SSRF via user-chosen URLs.
- **Injection-safe CR API paths** ([lib/clashapi.ts](lib/clashapi.ts)) — every path segment is validated (`VALID_TAG` regex, `idSeg`, `loc`, `reqName` + `encodeURIComponent`). The model can never construct an arbitrary URL.
- **Strong input validation on `/api/chat`** ([app/api/chat/route.ts:34](app/api/chat/route.ts:34)) — content-length cap, JSON guard, per-message length cap (600), message count cap (12), role whitelist, last-message-must-be-user.
- **BYO key hygiene** — used per-request, never persisted, error handler explicitly avoids logging key or body ([app/api/chat/route.ts:197](app/api/chat/route.ts:197)).
- **Ownership enforcement on chats** — all reads/writes keyed by the server-side session `uid`, never a client-supplied id ([app/api/chats/route.ts](app/api/chats/route.ts)).
- **Security headers baseline** ([next.config.mjs](next.config.mjs)) — `nosniff`, `X-Frame-Options: DENY`, referrer policy, permissions policy.
- **Timeouts on every outbound fetch** (`AbortSignal.timeout`) — no hung connections.
- **No XSS surface** — chat content rendered as React text nodes (auto-escaped); the only `dangerouslySetInnerHTML` is the static theme script.

### 🔴🟠🟡 Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| S1 | 🔴 Critical | **Next.js 14.2.5 has ~25 published advisories** incl. a critical authorization bypass (GHSA-f82v-jwr5-mffw), cache poisoning, SSRF, HTTP request smuggling, and multiple DoS vectors. The middleware auth bypass doesn't directly apply (no middleware here), but cache-poisoning and DoS ones do. | [package.json](package.json) | `npm install next@14.2.35` (same major/minor — low-risk bump), re-run `npm audit`. |
| S2 | 🟠 High | **BYO-key requests skip rate limiting entirely** ([app/api/chat/route.ts:119](app/api/chat/route.ts:119)) yet still execute server-side tools that use **your** `CR_API_TOKEN` via `clash_query`. Anyone with a free Groq key gets unlimited hits against your CR API quota (and your Upstash quota). | app/api/chat/route.ts | Rate-limit all requests — just give BYO a higher tier (e.g. 60/min), or rate-limit tool dispatch separately. |
| S3 | 🟠 High | **Client-supplied `account` object is interpolated into the system prompt unvalidated** ([app/api/chat/route.ts:131-149](app/api/chat/route.ts:131)). `name`, `arena`, `clan`, and every deck card name are arbitrary strings from the request body — an attacker can inject instructions into the privileged system section (defeating your "treat user text as data" rule) and pad huge deck arrays to inflate token cost on your Groq key. | app/api/chat/route.ts | Cap lengths (name ≤ 50, deck ≤ 8 entries, each ≤ 40 chars), strip newlines, and/or re-fetch the profile server-side from the tag instead of trusting the client's copy. |
| S4 | 🟡 Medium | **No Content-Security-Policy.** With an API key stored in localStorage, any future XSS = key theft. CSP is the backstop. The inline theme script needs a hash or nonce. | [next.config.mjs](next.config.mjs) | Add a CSP allowing `'self'`, PostHog host, Google avatar host; hash the theme script. |
| S5 | 🟡 Medium | **In-memory rate-limit fallback is ineffective on serverless** — per-instance state means concurrent lambdas each grant 10/min, and cold starts reset it. If Upstash env vars are unset in prod, you effectively have no limit. | [lib/ratelimit.ts](lib/ratelimit.ts) | Fail loudly (or refuse to serve the host key) in production when Upstash isn't configured. |
| S6 | 🟡 Medium | **`/api/chats` writes are unmetered** — an authenticated user can hammer POSTs (each triggers a full `HGETALL` + `HSET`) and drain your Upstash free-tier quota. Chat count is capped at 100 but write ops aren't. | [app/api/chats/route.ts](app/api/chats/route.ts) | Apply the same rate limiter to chats routes. |
| S7 | 🔵 Low | `getIp` trusts the first `x-forwarded-for` entry — fine on Vercel (platform-set), spoofable if you ever self-host without a trusted proxy. | [app/api/chat/route.ts:27](app/api/chat/route.ts:27) | Note it; use the platform-verified header if self-hosting. |
| S8 | 🔵 Low | No `Strict-Transport-Security` header in config (Vercel adds it on its domains; self-host wouldn't have it). | next.config.mjs | Add HSTS header. |
| S9 | 🔵 Low | API key in localStorage in plaintext — acceptable, disclosed in UI, but pairs with S4: CSP is what makes this okay. | app/app/page.tsx | Keep; fix S4. |

---

## 2. LLM / Agent layer

### ✅ What's good

- **The grounding architecture is the standout feature.** System prompt forbids stat numbers from memory; all math happens in deterministic TypeScript ([lib/compute.ts](lib/compute.ts)); the model only narrates tool output. This is exactly how to build a stats bot that doesn't hallucinate.
- **`clash_query` discover-then-project design** ([lib/clashapi.ts:171](lib/clashapi.ts:171)) — first call returns available field paths + scalar preview, second call projects exact dot-paths. Genuinely clever token-efficiency pattern; the 7 KB cap and 25-item array slice keep tool results bounded.
- **Prompt-injection posture in-band:** system prompt explicitly treats user text as data, refuses rule changes, scope-locks to Clash Royale.
- **Sensible knobs:** `temperature: 0.1`, `max_tokens: 800`, tool round cap, tag fallback for "my …" questions when the model forgets ([app/api/chat/route.ts:181](app/api/chat/route.ts:181)).
- **Tool errors returned as data** so the model can recover gracefully ([lib/tools.ts:138](lib/tools.ts:138)).

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| L1 | 🟠 High | **Tool-loop worst case blows the function timeout.** 10 rounds × up to 25 s per upstream call, but `maxDuration = 30`. A long chain gets killed by the platform mid-flight — user sees a generic error after burning tokens on every completed round. | [app/api/chat/route.ts:8,13](app/api/chat/route.ts:8) | Track an overall deadline (e.g. `Date.now() + 25_000`) and bail out of the loop with a friendly "took too long" response while you still can. |
| L2 | 🟡 Medium | **Broken truncation path:** `JSON.parse(s.slice(0, CAP - 40) + '"}')` will throw on almost any real JSON cut point, so oversized projections degrade to `{error: "Tool failed."}` instead of a truncated result. | [lib/clashapi.ts:187](lib/clashapi.ts:187) | Return the truncated **string** as the tool content with a note — don't re-parse it. |
| L3 | 🟡 Medium | **No global spend guard on the host Groq key.** 10/min/IP is per-IP; a botnet or many NATed users have no aggregate cap, and there's no daily budget or kill switch. | ratelimit.ts / chat route | Add a global daily counter in Redis (e.g. N requests/day total) that flips the route to "BYO key only" when exceeded. |
| L4 | 🔵 Low | Model output is likely markdown (`**bold**`, tables) but rendered as plain text — see F2. Either render markdown or add "plain text only, no markdown" to the system prompt. | app/api/chat/route.ts:15 | One-line prompt addition is the cheap fix. |
| L5 | 🔵 Low | `X-RateLimit-Remaining: -1` sent for BYO requests — cosmetic nonsense value. | app/api/chat/route.ts:167 | Omit the header when BYO. |

---

## 3. Data layer (dataset + pipeline)

### ✅ What's good

- Storing **level-11 base values + the scaling law** instead of a full level matrix is the right compact representation; `scale()` in compute.ts matches the documented formula.
- Multi-unit cards handled properly (`units[]` with per-unit hp/damage).
- Wiki parsing is defensive: markup stripping, per-card try/catch so one bad page doesn't kill the run, sub-page filtering.
- `fetchedAt` timestamp surfaced to the model so it can state data currency.

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| D1 | ✅ FIXED | **Was: dataset contained zero spells and missed all modern-format cards (e.g. Ronin).** Root causes were (a) only `Troop_Cards`/`Building_Cards` categories fetched, and (b) the parser only read the old `vardefine` stat format, silently skipping every card that uses the newer per-level `unit-statistics-table` (Ronin, champions, tower troops). **Now:** the fetcher unions all card categories (troops, buildings, spells, tower troops, champions), parses both stat formats, and captures every published field plus each card's special mechanic (champion ability, parry, dash…). Dataset went 100 → **144 cards**, all types, including Ronin. Mass/weight/hitbox aren't in the wiki source and are reported as unavailable rather than hallucinated. |
| D2 | 🟡 Medium | **No sanity check before overwriting `cards.json`.** A wiki template change could silently produce 5 half-parsed cards and the script would happily write them; next deploy ships a broken dataset. | [scripts/fetch-cards.mjs:130](scripts/fetch-cards.mjs:130) | Assert `cards.length >= 95` and spot-check a known card (e.g. Knight hp within a sane range) before writing; exit non-zero otherwise. |
| D3 | 🔵 Low | Data goes stale with every balance patch; refresh is manual (README even says so). | — | Pair with C1: scheduled CI job that runs the fetch, diffs, and opens a PR. |
| D4 | 🔵 Low | The raw `attributes` blob is stored per card but never consumed by the app — dead weight in the bundle (cards.json is imported into the server bundle). | scripts/fetch-cards.mjs | Drop it from the output, or keep it for debugging and strip at import time. |

---

## 4. Database (Upstash Redis)

### ✅ What's good

- Correct key design: everything namespaced per authenticated uid (`chats:{uid}`), ids from the session, never the client.
- Per-user bounds: 100 chats max with oldest-eviction, 100 messages × 8 KB cap per chat, sanitization of shape server-side.
- Graceful degradation when Redis is unconfigured (guest-only mode, no crashes).

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| B1 | 🟡 Medium | **`listChats` does `HGETALL` of the entire hash — full message bodies — just to build a metadata list**, and it's called on every save too ([lib/store.ts:29,45](lib/store.ts:29)). Worst case that's ~100 chats × 800 KB read per sidebar refresh. Costs Upstash bandwidth and latency. | lib/store.ts | Keep a separate `ZSET` (score = updatedAt, member = `id\|title`) for metadata; `HGET` individual chats only when opened. |
| B2 | 🔵 Low | `saveChat` eviction has a read-then-write race — two concurrent saves can both pass the count check. Worst case: a user briefly exceeds 100 chats. Harmless at this scale. | lib/store.ts:46 | Ignore, or use a Lua script / `HLEN` check. |
| B3 | 🔵 Low | `getProfile` / `setProfile` are dead code — defined, never called anywhere. | [lib/store.ts:59](lib/store.ts:59) | Delete, or wire up (server-side tag storage would also help fix S3). |
| B4 | 🔵 Low | No TTL/retention policy on stored chats — fine for a hobby app, but state an intent (privacy page implies indefinite retention until contact). | — | Optional: TTL or periodic cleanup. |

---

## 5. Auth

### ✅ What's good

- Google-only identity with the explicit (and correct) design note that a player tag is public data and must never authenticate anyone ([auth.ts](auth.ts)).
- JWT session strategy — no session DB needed; stable `sub` used as the storage key.
- All chats endpoints check the session before touching data; 401s are consistent.
- Guest mode is a real, honest fallback rather than a fake account.

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| A1 | 🟡 Medium | **`next-auth@5.0.0-beta.32` — a beta auth library in production.** v5 betas have had breaking changes and occasional security patches; you're pinned by caret to a moving beta line. | package.json | Accept knowingly (v5 beta is widely used with App Router) but pin exactly (remove `^`) and watch releases; migrate to stable when released. |
| A2 | 🔵 Low | No CSRF concern found on state-changing routes (SameSite=Lax auth cookie + JSON body), but this holds only as long as you never add form-encoded handlers — worth a comment. | — | Note only. |

---

## 6. Frontend / Design / UX

### ✅ What's good

- **Polished for an overnight build:** coherent Clash-flavored visual identity (Lilita One + Nunito, gold/blue palette), full light/dark theming with a flash-of-wrong-theme prevention script ([app/layout.tsx:44](app/layout.tsx:44)), responsive sidebar with scrim on mobile.
- Sensible app states: onboarding (sign-in vs guest vs tag), empty state with starter prompts (contextual — different when a tag is linked), typing indicator, error surface, autosizing composer with Enter-to-send/Shift-Enter newline.
- Icon buttons have `aria-label`s; Google avatar uses `referrerPolicy="no-referrer"`; external links use `rel="noopener noreferrer"` consistently.
- Optimistic chat-delete + list refresh; localStorage persistence wrapped in try/catch throughout (private-mode safe).
- Landing page communicates the value prop and the "no made-up numbers" differentiator clearly; disclaimers visible in-app, not buried.

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| F1 | 🟡 Medium | **A11y gaps on the chat list:** history items and the delete "×" are clickable `div`/`span`s — no keyboard access, no `role`, no focus management. Also no visible `:focus-visible` styles and no `prefers-reduced-motion` handling for the typing/bounce animations. | [app/app/page.tsx:318](app/app/page.tsx:318), globals.css | Make them `<button>`s; add focus-visible outlines; wrap animations in a reduced-motion media query. |
| F2 | 🟡 Medium | **Assistant replies render as raw plain text** — Groq/OpenAI models will emit markdown (`**`, lists, tables) which shows as literal asterisks. | [app/app/page.tsx:425](app/app/page.tsx:425) | Render sanitized markdown (e.g. `react-markdown`, no raw HTML), or tell the model "plain text only" (see L4). |
| F3 | 🔵 Low | **Stale-response race:** click "New chat" while a reply is in flight → `setMessages(done)` in the old closure resurrects the previous conversation into the fresh chat view. | [app/app/page.tsx:278](app/app/page.tsx:278) | Capture `chatId` at send time and ignore the result if the active chat changed. |
| F4 | 🔵 Low | Chat delete is instant and irreversible with no confirm/undo. | app/app/page.tsx:253 | Add a small confirm or 5-second undo toast. |
| F5 | 🔵 Low | No `error.tsx` / `loading.tsx` route boundaries — an uncaught client error white-screens the app shell. | app/ | Add a root error boundary. |
| F6 | 🔵 Low | PWA manifest exists but there's no service worker — "installable" but fully broken offline. Fine, just know the install prompt over-promises slightly. | app/manifest.ts | Optional: basic offline fallback page. |

---

## 7. CI/CD, testing, containerization

### ✅ What's good

- Clean `tsc --noEmit` under `strict: true`; production build passes (verified this audit).
- Tiny dependency footprint (6 runtime deps) — small attack/maintenance surface.
- Vercel one-click deploy story is documented in the README, env vars enumerated.

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| C1 | 🟡 Medium | **No CI whatsoever.** Nothing runs `tsc`/build/audit on push; the scheduled card-refresh the README suggests doesn't exist. | — | Add one GitHub Actions workflow: `npm ci && npx tsc --noEmit && npm run build` on push, plus a weekly cron job running `fetch-cards` (with D2's sanity check) that opens a PR. |
| C2 | 🟡 Medium | **No ESLint config** — the code carries `eslint-disable` comments but eslint isn't installed, so nothing ever lints. `next build` silently skips it. | package.json | `npm i -D eslint eslint-config-next` + minimal `.eslintrc.json`. |
| C3 | 🟡 Medium | **Zero tests.** `compute.ts` (scaling, one-shot logic), `normalizeTag`, and `validate()` are pure functions — the highest-value, cheapest tests possible; the one-shot math is the product's core correctness claim. | — | A dozen `vitest`/`node:test` cases; wire into C1. |
| C4 | 🔵 Low | **No containerization** — Vercel-only. Fine as a choice, but there's no `Dockerfile` for portability and no `engines` field in package.json pinning Node. | package.json | Add `"engines": { "node": ">=20" }`; a standard Next standalone Dockerfile is ~15 lines if you ever want to leave Vercel. |
| C5 | 🔵 Low | No dependency update automation (Dependabot/Renovate) — how S1 happened. | — | Enable Dependabot; one file. |

---

## 8. Observability & operations

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| O1 | 🟡 Medium | **No error tracking, no metrics, no alerting.** Two `console.error` calls are the entire observability story. You won't know the Groq key is rate-limited, the CR proxy is down, or the truncation bug (L2) is firing until users complain. | — | Add Sentry (free tier, ~10 lines) for both client and route handlers; watch Vercel function logs; optionally a lightweight `/api/health` that checks env presence. |
| O2 | 🔵 Low | No request IDs or structured logging — debugging a user report means guesswork. | — | Log a short random id per chat request in error paths. |

---

## 9. Legal / compliance / content

### ✅ What's good

- Supercell Fan Content Policy: "unofficial, not endorsed" disclaimers on the landing page, in-app, in onboarding, and in the footer — consistently. This is the policy's core requirement.
- Honest, readable privacy page that matches actual behavior (verified against the code: guest data really is localStorage-only; chats really are keyed to Google id; keys really never persist server-side).
- Cookieless PostHog (`persistence: "memory"`, no session recording) — the "no consent banner" claim holds up.

### Findings

| # | Severity | Finding | Location | Fix |
|---|----------|---------|----------|-----|
| G1 | 🔵 Low | **Wiki data licensing:** Fandom content is CC-BY-SA; attribution exists in the README but not in the product UI where the data is used. | app footer | Add "Card stats from the Clash Royale Wiki (CC-BY-SA)" to the in-app disclaimer line. |
| G2 | 🔵 Low | Privacy page promises deletion "contact us" but lists no contact method, and there's no self-serve delete. | app/privacy/page.tsx | Add an email link; ideally a "delete my data" button (one `DEL chats:{uid}` call — trivial with existing code). |
| G3 | 🔵 Low | README says the whole stats table is handed to the model each request — the implementation moved to tool-calling. Docs drift. | README.md | Update the "How it stays correct" section. |
| G4 | 🔵 Low | Fan-art PNG assets (`char-*.png` etc.) presumably from the Supercell fan kit — permitted under the policy, but keep the source noted in `public/assets/README.md`. | — | Verify/note provenance. |

---

## Prioritized fix list

**Before deploy (≈ half a day):**
1. **S1** — `npm install next@14.2.35`
2. **S2** — rate-limit BYO requests (higher tier is fine)
3. **S3** — validate/cap the `account` fields before prompt injection into system prompt
4. **D1** — add spells to the dataset + tool enum
5. **L1** — overall deadline for the tool loop

**Week one:**
6. **L2** (truncation bug), **L3** (global spend cap), **S4** (CSP), **S5/S6** (require Upstash in prod; meter chats writes)
7. **C1/C2/C3** — CI workflow, ESLint, tests for `compute.ts`
8. **B1** — metadata zset instead of HGETALL
9. **F1/F2** — a11y buttons + markdown rendering
10. **O1** — Sentry

**Later:** everything 🔵.

---

*Audit performed by Claude (Fable 5) — static review + build/type/dependency verification; no penetration testing or load testing performed.*

---

## Addendum — Coaching upgrade (2026-07-22)

The bot was extended from a stats-only lookup into a grounded **coach** without weakening
the anti-hallucination posture:

- **New grounded sources of truth.** `data/knowledge.json` (curated: 7 archetypes, all 144
  card roles, deck-building rules, synergies/counters, lore) and `data/meta.json` (derived
  by `scripts/fetch-meta.mjs` from ~1,100 real top-ranked battlelogs via the official CR
  API; RoyaleAPI scrape attempted first but 403s behind Cloudflare and falls back). Card
  strategy text now captured per card from the wiki.
- **New retrieval/deck tools** (`get_archetype`, `list_archetypes`, `card_role`, `get_meta`,
  `build_deck`, `lore_lookup`) in `lib/knowledge.ts` + `lib/deckbuilder.ts`, wired into the
  same `dispatchTool` switch and the `guardReply` leak filter.
- **Two-tier grounding contract** replaces the "never say anything from memory" rule: hard
  facts (numbers, meta, lookups) stay tool-only; strategic reasoning is allowed but must
  build on retrieved facts. Meta answers carry an `asOf` date.
- **Markdown rendering** via `react-markdown` (no raw HTML — XSS posture preserved), fixing
  F2/L4. `max_tokens` 800 → 1200 for richer coaching.
- **Tests + CI:** vitest coverage for the deck builder invariants + knowledge/meta lookups
  (58 tests green); `tests/eval.golden.md` regression checklist; a weekly `refresh-meta`
  workflow mirroring the card refresh.

Still open from the original audit (unchanged by this work): S1-pile dependency advisories,
S2/S3 rate-limit + account-injection items already addressed in the base commit, and the
observability (O1) gap.
