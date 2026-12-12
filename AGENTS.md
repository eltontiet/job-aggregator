# AGENTS.md — Job Aggregator

> **Instructions for any AI agent working in this repo. Read this file first,
> before exploring or changing code.**

## Standing instruction: keep this file current (user, 2026-12-11)

The user will give new instructions, preferences, and decisions in future
sessions. **Whenever that happens, update this file in the same session** —
don't wait to be asked again:

1. Reflect the new instruction/preference in the relevant section below
   (edit the existing text; don't just append a contradictory note).
2. Append a dated entry to the [Instruction & decision log](#instruction--decision-log)
   at the bottom: what the user asked for, and what you changed as a result.
3. If a new instruction conflicts with something here, the user's latest
   instruction wins — resolve the conflict and update the file accordingly.
4. Keep this file accurate and lean: prune stale facts, fix anything the
   codebase has outgrown. `README.md` is the human-facing doc; this file is
   the agent-facing source of truth for context and working conventions.

---

## 1. What this project is

A **personal, single-user job-search web app** for the user (the only user —
this is not a multi-tenant SaaS):

- **Aggregates job postings** from multiple external sources into one database.
- **Scores each posting against the user's resume** and recommends what to
  apply to.
- **Explains gaps**: which skills a posting asks for that the resume doesn't
  evidence, i.e. concrete advice on what to add/change in the resume.
- **Tracks applications** through a pipeline: `saved → applied →
  interviewing → offer / rejected`.

The user interacts by prompting an agent session-by-session to extend it.
The app will be **deployed on the user's own VPS** (Linux, Docker).

## 2. Stack and key decisions

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 15 + React 19 + TypeScript (strict) | Single full-stack app: pages + `.route.ts` API routes. No separate backend service. |
| Styling | Tailwind CSS v4 (`@tailwindcss/postcss`) | `src/app/globals.css` is just `@import "tailwindcss";` |
| Database | PostgreSQL 16 + Prisma 6 | Chosen over SQLite so full-text search / `pgvector` are available later without changing DB. |
| Deployment | Docker Compose (`app` + `db`) | Primary way to run, locally and on the VPS. DB port is **not** published to the host. |
| Matching (v1) | Rule-based keyword scoring | Deliberately simple/explainable; designed to be swapped/augmented by LLM or embeddings later without changing the `MatchReport` shape. |

Decisions made at scaffold time (2026-12-11) and their rationale:

- **Next.js was picked over e.g. SvelteKit/FastAPI+SPA** because the user
  delegated framework choice and a monolith minimises VPS moving parts.
- **Docker-first development**: the user's Windows dev machine has **Node 16**,
  which cannot run Next 15 (needs ≥ 20). Everything is therefore built/run via
  Docker (`node:22-alpine` images); `.nvmrc` pins Node 22 if they install it.
  Don't tell the user to `npm run dev` locally unless Node ≥ 20 is confirmed.
- **Schema applied with `prisma db push` in `docker-entrypoint.sh`** on every
  start — pragmatic pre-1.0; switch to `prisma migrate deploy` + committed
  migrations once the schema stabilises (roadmap item).
- **No auth yet** (see §7 security posture). Single-user tool; latest resume
  is always "the" resume for scoring.

## 3. Repository map

```
prisma/
  schema.prisma        Models: Job, Resume, Application, IngestionRun, SearchProfile
  seed.mjs             4 sample jobs (source="seed") + labelled sample resume
src/
  lib/
    db.ts              PrismaClient singleton
    skills.ts          Curated skill vocabulary (SKILLS) + extractSkills(text)
    matching.ts        scoreJobAgainstResume() -> MatchReport | null
    ingest.ts          runIngestion(sourceId?) -> upsert all fetched jobs, log IngestionRun
    sources/
      types.ts         NormalizedJob, JobSource interface, stripHtml(), toDate()
      remoteok.ts      RemoteOK adapter (keyless: https://remoteok.com/api)
      arbeitnow.ts     Arbeitnow adapter (keyless job-board-api, ?remote=true)
      linkedin.ts      LinkedIn jobs-guest search; descriptions from JobPosting JSON-LD
      indeed.ts        Indeed direct HTML scraper (best-effort; usually 403 bot-wall)
      glassdoor.ts     Glassdoor direct HTML scraper (best-effort; usually 403 bot-wall)
      serpapi.ts       Google Jobs via SerpApi — aggregates LinkedIn/Indeed/Glassdoor;
                       needs SERPAPI_KEY env, sources named google-linkedin etc.
      adzuna.ts        Adzuna API (default country ca, ADZUNA_COUNTRY override);
                       needs ADZUNA_APP_ID/ADZUNA_APP_KEY env, sources adzuna-ca etc.
      html.ts          Shared portal helpers: headers, fetchHtml, clean/decode, salary,
                       segmentBy, getSearchQueries() (JOB_SEARCH_KEYWORDS env)
      index.ts         SOURCES registry — register new adapters here
  app/
    page.tsx           Dashboard: counts, top matches, latest postings, Fetch button
    jobs/page.tsx      Job list: search q, remote-only, sort newest|match
    jobs/[id]/page.tsx Job detail + gap analysis + Save & track
    resume/page.tsx    Resume form + saved resumes + best matches
    applications/page.tsx  Pipeline board grouped by status
    api/health/route.ts          GET liveness + DB check
    api/jobs/route.ts            GET jobs (+ match vs latest resume)
    api/ingest/route.ts          POST {source?, location?} ingest one/all sources (maxDuration 300)
    api/location/route.ts        GET/POST/DELETE the saved location label (default SearchProfile)
    api/location/ip/route.ts     GET IP-based location suggestion (ipapi.co; private IPs → located:false)
    api/resumes/route.ts         GET list / POST JSON {name?, rawText} or multipart PDF/TXT upload (unpdf extraction, 10 MB cap; auto skill detection)
    api/applications/route.ts    GET list / POST {jobId,...} (one per job; scores on save)
    api/applications/[id]/route.ts PATCH {status?, notes?}
  components/
    JobCard.tsx, MatchBadge.tsx        (server-renderable)
    IngestButton.tsx, SaveJobButton.tsx, ResumeForm.tsx, ResumeUploadForm.tsx, StatusSelect.tsx, LocationCard.tsx  ("use client")
Dockerfile / docker-compose.yml / docker-entrypoint.sh
.env.example (copy to .env) / README.md (human docs)
```

### Data model essentials (`prisma/schema.prisma`)

- `Job`: `source` + `externalId` are a compound unique key — this is the
  dedup mechanism for ingestion. `tags String[]` = skills from the source.
- `Resume`: `rawText` + `skills[]` (detected at save time via `extractSkills`).
- `Application`: one per job; stores `matchScore` and `matchReport` (Json)
  captured at save time; `status` is a plain string, validated in the PATCH route.
- `IngestionRun`: audit log of every fetch (source, fetched/created, ok, message).
- `SearchProfile`: reserved for future saved-search/recommendation features; unused by UI so far.

## 4. How the core pieces work

- **Ingestion** (`src/lib/ingest.ts`): for each registered `JobSource`, call
  `fetchJobs()` → `NormalizedJob[]`, upsert on `(source, externalId)` counting
  created vs updated, and always write an `IngestionRun` (including failures).
  A source failing must not break ingestion of the others.
- **Adding a source**: implement `JobSource` (`src/lib/sources/<name>.ts`),
  normalise into `NormalizedJob`, register it in `src/lib/sources/index.ts`.
  No API-route or ingest changes needed.
- **Big-portal reality (verified 2026-12-11)**: LinkedIn's public jobs-guest
  endpoint works from residential IPs (detail pages: parse the schema.org
  `JobPosting` JSON-LD, fetch sequentially with pauses — parallel bursts and
  Node TLS fingerprints get HTTP 429). Indeed and Glassdoor bot-wall almost
  everything (403 even on their homepages, from residential *and* datacenter
  IPs), so their direct adapters exist but usually fail gracefully with a
  logged `IngestionRun`. The reliable VPS route to all three portals is
  `serpapi.ts` (Google Jobs; free `SERPAPI_KEY`, aggregate cost per query).
  Google Jobs location search is US-centric — non-US locations (Berlin,
  tested in several formats) return a "hasn't returned any results" error, so
  the adapter falls back to a global search per query on that error.
  LinkedIn's guest `location` param without a geoId is likewise best-effort.
  SerpApi returns results under `jobs_results` (not `jobs` — adapter accepts
  both) and each job's direct posting link is in `apply_options[0].link`
  (preferred over the Google `share_link`). Compose must pass `SERPAPI_KEY`
  (and `JOB_SEARCH_KEYWORDS`) into the app container — see `docker-compose.yml`;
  changing `.env` requires recreating the app (`docker compose up -d`).
- **Skill detection** (`src/lib/skills.ts`): word-boundary regex over a curated
  vocabulary. **Extend `SKILLS` when matching quality matters** — it drives both
  resume skills and description-skill detection. (Server-side only: uses regex
  lookbehind.)
- **Matching v1** (`src/lib/matching.ts`): score = 60% × (job tags found in
  resume) + 40% × (known skills in title/description found in resume).
  Returns `{ score 0–100, matchedSkills, missingSkills, summary }`
  (`MatchReport`). Keep this output shape stable when upgrading the scorer
  (LLM/embeddings) — UI and `Application.matchReport` depend on it.
  Known quirk: jobs with no tags/description skills default those components
  to 0.5, so a tagless job can score ~50% with no listed gaps.

## 5. Running, developing, verifying

Docker is the supported path everywhere:

```bash
cp .env.example .env                  # set a strong POSTGRES_PASSWORD
docker compose up -d --build          # app on http://localhost:3000 (APP_PORT overridable)
docker compose logs -f app            # entrypoint runs `prisma db push` then `next start`
docker compose run --rm app node prisma/seed.mjs   # sample data (bypasses entrypoint db-push)
docker compose down                   # stop (add -v to wipe the pgdata volume)
curl http://localhost:3000/api/health # {"ok":true,"db":"up",...}
```

Non-Docker local dev (only if Node ≥ 20 is available — the current dev
machine's Node 16 is **not**):

```bash
npm install && npx prisma db push && npm run db:seed && npm run dev
```

Gotchas learned the hard way:

- **Docker Desktop on the Windows dev machine may not be running.** If
  `docker ps` fails to connect to the pipe, start
  `C:\Program Files\Docker\Docker\Docker Desktop.exe` and wait for the engine.
- **`docker compose` fails to parse `.env`** (e.g. "unexpected character # in
  variable name"): a stray-text first line got prepended when editing `.env`
  by hand. Inspect masked (`ForEach-Object` replacing values) and fix line 1.
- **App restart-looping with `exec ./docker-entrypoint.sh: no such file or
  directory`** = CRLF line endings crept into the working copy of
  `docker-entrypoint.sh` (Windows tools can rewrite it despite
  `.gitattributes` pinning LF). Normalise to LF and rebuild.
- **PowerShell mangles inline JSON** for `curl -d`. Test APIs with
  `Invoke-RestMethod -Body ($obj | ConvertTo-Json)` instead, or pipe a
  payload file. Same for SQL: write a `.sql` file (in the temp dir, not the
  repo) and pipe it to `docker compose exec -T db psql ...`.

### Definition of done for a change

1. `docker compose up -d --build` succeeds (this also type-checks; there is
   no ESLint config — `next.config.ts` sets `eslint.ignoreDuringBuilds`).
2. `GET /api/health` returns ok and the touched pages/routes return 200.
3. Exercise the actual changed flow end-to-end (e.g. POST a resume, check its
   skills; re-run ingest and confirm dedup counts) — not just that it compiles.
4. Clean up any test data you created (test resumes become "latest" and would
   skew scoring).
5. Update `README.md` if user-facing behaviour changed; update **this file**
   per the standing instruction above.
6. Commit on `main` (see git notes in §8).

## 6. Deployment (user's VPS)

- Clone the public repo (`git clone https://github.com/eltontiet/job-aggregator.git`),
  set `.env` → `docker compose up -d --build`.
- Updates: `git pull && docker compose up -d --build` (schema auto-applies via
  entrypoint `db push`).
- Backups: DB is the `pgdata` volume; `docker compose exec db pg_dump -U jobagg jobagg > backup.sql`.
- HTTPS: Caddy/Nginx reverse proxy to `localhost:3000` (sample Caddyfile in README).
- Scheduled fetching (until in-app scheduling exists): VPS cron
  `0 8 * * * curl -s -X POST localhost:3000/api/ingest >/dev/null`.

## 7. Security posture — important

- **No authentication exists yet.** The app holds the user's resume and is
  meant to be single-user. **Never advise exposing it publicly without auth**
  (or localhost-bind + authenticated reverse proxy). Adding login is roadmap #1.
- Secrets live only in `.env` (gitignored — verify it's never committed).
  A local `.env` with the placeholder password from `.env.example` may exist
  on the dev machine; the VPS `.env` must have its own strong `POSTGRES_PASSWORD`.
- Postgres stays unpublished (compose has no `db` ports) — keep it that way.
- Outbound calls: only the ingestion sources (RemoteOK/Arbeitnow HTTPS GETs
  with a descriptive User-Agent). No analytics/trackers.

## 8. Conventions in this codebase

- **Server Components fetch Prisma directly** and pages exporting DB queries
  set `export const dynamic = "force-dynamic"` so builds never need a DB
  (Dockerfile supplies a dummy `DATABASE_URL` at build time for safety).
- **Client components only where interaction is needed** (`"use client"` in
  `src/components/*Button.tsx`, `ResumeForm.tsx`, `StatusSelect.tsx`); they
  call the API routes and `router.refresh()`.
- **Tailwind styling**: stone/white palette, emerald = good match/apply,
  amber = warning/gaps. Solid colours only — no gradients.
- Keep the `MatchReport` and `NormalizedJob` shapes stable (see §4).
- Git/GitHub: local repo initialised 2026-12-11 on branch `main`; pushed to the
  **public** GitHub repo `eltontiet/job-aggregator`
  (https://github.com/eltontiet/job-aggregator, remote `origin`, HTTPS).
  GitHub CLI 2.106.1 is installed (winget) and authenticated as `eltontiet`
  (keyring). Global git identity is `Elton <eltontiet@gmail.com>` — plain
  `git commit` uses it (the pre-push history was rewritten from a placeholder
  identity to it). `.gitattributes` pins LF for `*.sh`/`Dockerfile`
  (Windows checkout safety).
- `.env`, `node_modules/`, `.next/` are gitignored. Don't commit `.env`.

## 9. Current status (as of 2026-12-11)

- **Pushed to GitHub**: public repo `eltontiet/job-aggregator`, `main` tracking
  `origin/main`; `.env` verified untracked before pushing.
- **Portal sources (2026-12-11)**: LinkedIn adapter verified live (20 jobs in
  local DB, majority with JSON-LD descriptions); Indeed/Glassdoor direct
  adapters verified to 403-fail gracefully; SerpApi Google Jobs adapter
  verified live with the user's key (20 jobs: 5 google-linkedin, 1
  google-indeed, 0 google-glassdoor in the default queries, 14 other portals;
  dedup re-run clean; URLs prefer direct apply links). Jobs page + `/api/jobs`
  support `location=` (and `source=`) filters, verified live (`location=Berlin`).
- **Adzuna Canada adapter (2026-12-11)**: implemented (official API, `ca`
  default); build passes and the missing-key failure path is verified live.
  Live fetch test pending the user's free ADZUNA_APP_ID/ADZUNA_APP_KEY in
  `.env` (Compose passthrough already wired).
- **PDF resume upload (2026-12-11)**: `POST /api/resumes` accepts multipart
  PDF/TXT (unpdf extraction verified live: generated test PDF → 15 skills;
  TXT upload and unsupported-type 400 also verified; test resumes cleaned up).
- **Location-aware fetching (2026-12-11)**: dashboard `LocationCard` sets the
  location via browser geolocation + BigDataCloud reverse-geocode (response
  shape verified live: Berlin coords → "Berlin, Germany"), manual entry, or a
  confirmed IP suggestion (`/api/location/ip` verified: private IP →
  located:false; X-Forwarded-For 8.8.8.8 → Mountain View). Label persists in
  localStorage + DB (`/api/location`); `runIngestion` uses explicit param →
  saved profile → none, and passes it to LinkedIn/Indeed/Glassdoor/SerpApi.
  SerpApi location search is US-centric (Berlin → no-results error), so that
  adapter falls back to global per query (verified: 20 fetched with Berlin
  saved). LinkedIn location-param run hit HTTP 429 — bias unverified live.
  Browser geolocation permission flow itself is untested (needs a real
  browser); test saved location was deleted after verification.
- Scaffold **complete and verified**: production Docker build passes; health
  endpoint, all five pages, seed, live ingestion (100 RemoteOK + 300 Arbeitnow
  jobs at verification time, dedup confirmed on re-fetch), resume skill
  detection, and application create/status-change all exercised successfully.
- Local DB volume therefore contains real ingested jobs plus 4 seed jobs; the
  active resume is the labelled sample (`Sample Resume (replace with yours)`)
  until the user pastes their own. A fresh VPS/deploy DB starts empty — use
  seed or the Fetch button.
- Stack may be left running locally on port 3000; check with `docker compose ps`.

## 10. Roadmap / known gaps (prompted features, in suggested order)

1. **Authentication** (single-user password or Auth.js) — before public exposure.
2. **Resume upload**: PDF/TXT upload with server-side extraction (unpdf) is in.
   Still possible: DOCX support and OCR for scanned/image-only PDFs.
3. **LLM tailoring**: per-job resume advice (bullet rewrites, keywords) via an
   LLM API; extend `MatchReport`, don't replace its shape. Needs user's API key/config.
4. **More sources**: LinkedIn/Indeed/Glassdoor adapters added (direct scrapers
   usually bot-blocked; SerpApi Google Jobs is the reliable route — needs the
   user's free `SERPAPI_KEY`). Still possible: Adzuna, USAJobs, employer
   Greenhouse/Lever boards (some need API keys — ask user). Canadian
   shortlist (researched 2026-12-11): **Adzuna CA** is the top add — official
   API, country code `ca`/CAD, free self-serve app_id/app_key, `where`
   location param (developer.adzuna.com). Next: Jooble CA (free key on
   request, reported 500-request lifetime cap), Talent.com publisher API
   (partner-gated). Job Bank open data is a monthly ~52 MB UTF-16 TSV
   (~59k postings, ~1 month lag, no apply URLs/descriptions) — poor fit for
   live job discovery. Eluta/Jobillico/Workopolis/Indeed.ca etc. have no
   public API.
5. **In-app scheduling + alerts** ("N new jobs ≥80% match"), and email/webhook notifications if wanted.
6. **Smarter recommendations**: embeddings/`pgvector`, salary/location filters, saved searches (`SearchProfile` exists).
7. **Prisma migrations**: replace entrypoint `db push` with `migrate deploy` once schema settles.
8. ESLint config if/when linting is wanted (`ignoreDuringBuilds` currently on).

## Instruction & decision log

_Newest first. Add an entry for every new user instruction, and update the
sections above to match._

- **2026-12-11 — Adzuna Canada source added at user's choice.** User picked
  "Add Adzuna Canada" from the research shortlist. → Implemented `adzuna.ts`
  (official API; `ADZUNA_APP_ID`/`ADZUNA_APP_KEY` required, `ADZUNA_COUNTRY`
  defaults to `ca`; user's saved location passed as `where`; sources stored
  as `adzuna-{country}`; snippets only on the free tier). Added env to
  `.env.example` and Compose passthrough. Verified: Docker build passes,
  health OK, missing-key ingest fails gracefully with a clear logged message.
  Live test pending the user registering a free key and adding it to `.env`.
- **2026-12-11 — Canadian portal research at user's request (no code changed).**
  User asked for job portals that work well for Canada. → Researched and
  ranked by (Canadian coverage × programmatic access): Adzuna CA first
  (official free self-serve API, `ca` endpoint verified live), then Jooble CA
  (free key on request) and Talent.com (partner API); Job Bank open data
  assessed and deprioritised (monthly bulk file, no apply links/descriptions);
  Eluta/Jobillico/Workopolis/Indeed.ca/ZipRecruiter.ca have no public API.
  Shortlist recorded in roadmap item 4. Implementation pending user's choice
  (Adzuna/Jooble need free keys registered by the user).
- **2026-12-11 — Location detection + location-based fetching, at user's
  request.** User asked to fetch based on location and obtain the user's
  location via IP or location services. → Added `LocationCard` (dashboard):
  browser geolocation with keyless BigDataCloud reverse-geocoding, manual
  entry, and IP-suggestion confirmation; label saved to localStorage and the
  DB via `/api/location`. Threaded an optional `location` through
  `JobSource.fetchJobs()` into LinkedIn/Indeed/Glassdoor/SerpApi searches and
  `/api/ingest`; `runIngestion` falls back to the saved profile location.
  SerpApi's Google Jobs location search proved US-centric (Berlin returns
  no-results in all tested formats), so that adapter retries globally per
  query on that error. Verified: IP endpoint (private + XFF cases), BDC
  shape, saved-location CRUD, SerpApi fallback ingest (20 jobs), dashboard UI.
  LinkedIn's Berlin run was 429 rate-limited (bias unverified); real-browser
  geolocation permission flow remains untested here.
- **2026-12-11 — PDF resume upload added at user's request.** → `unpdf`
  added; `/api/resumes` now also accepts multipart PDF/TXT uploads (10 MB cap,
  clear errors for unsupported/empty/scanned-no-text files), extracting text
  server-side into the same Resume+skills flow. New `ResumeUploadForm`
  component on the Resume page above paste-text. Verified end-to-end with a
  generated text PDF (15 skills detected), a TXT upload (filename as default
  name), and an unsupported-type rejection; test resumes deleted afterwards.
- **2026-12-11 — SerpApi key added by user and tested.** User added
  `SERPAPI_KEY` to `.env` and asked for a test. → Found Compose wasn't passing
  the key into the app (added passthrough for `SERPAPI_KEY`/`JOB_SEARCH_KEYWORDS`),
  fixed a garbled `.env` first line that broke Compose parsing, and fixed the
  adapter to read SerpApi's `jobs_results` array (it previously read `jobs`
  and silently fetched 0). Verified live: 20 jobs ingested (5 LinkedIn,
  1 Indeed, 14 other portals via Google; Glassdoor didn't surface in the
  default queries), dedup re-run clean (0 created / 20 updated), URLs switched
  to direct `apply_options` posting links. ~11 SerpApi searches used in testing.
- **2026-12-11 — LinkedIn/Indeed/Glassdoor sources + location filter, at user's
  request.** → Added direct adapters for LinkedIn (working from residential IP;
  JSON-LD description enrichment, sequential pacing against 429s), Indeed and
  Glassdoor (best-effort parsers; verified 403 bot-walled from this network, so
  they fail gracefully with logged runs), plus a SerpApi Google Jobs adapter
  aggregating all three portals reliably from a VPS once `SERPAPI_KEY` is set
  (sources `google-linkedin`/`google-indeed`/`google-glassdoor`). Search terms
  shared via `JOB_SEARCH_KEYWORDS` env. Added location filter (text input with
  datalist of known locations) and a source filter to the Jobs page and
  `/api/jobs`. Also hit and documented a CRLF `docker-entrypoint.sh` failure.
- **2026-12-11 — Added to GitHub at user's request.** User chose public visibility,
  repo name `job-aggregator`, and installing GitHub CLI with a one-time browser
  login. → Installed `gh` 2.106.1 via winget, user authenticated as `eltontiet`,
  rewrote pre-push commit authors to the global git identity, verified `.env`
  untracked, created https://github.com/eltontiet/job-aggregator (public) and
  pushed `main`. Updated §6/§8/§9 and README clone URL accordingly.
- **2026-12-11 — AGENTS.md created at user's request.** User instructed:
  "add an agents.md file with all the context needed, and continue to update
  it as I provide new instructions." → This file created; standing instruction
  recorded at the top and applied from now on.
- **2026-12-11 — Project scaffolded.** User asked for a job-aggregator website
  with posting aggregation, apply recommendations, and resume-improvement
  advice, delegating framework choice, to be deployed on their VPS.
  → Chose Next.js 15 + TypeScript + Tailwind v4 + PostgreSQL/Prisma +
  Docker Compose; built ingestion (RemoteOK, Arbeitnow), rule-based matching
  with gap analysis, resume page, application pipeline, seed data; verified
  via `docker compose up --build` and live API tests; initialised git on `main`.
