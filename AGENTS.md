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
5. **Push back when something doesn't make sense (user, 2026-12-12).** If a
   request contradicts a previous decision, constraint, or verified finding
   recorded here (or if the user states a fact that contradicts repo docs),
   say so explicitly — name the conflicting decision and why it matters,
   propose the better-fitting alternative, and let the user choose. Don't
   silently comply or silently dismiss; surface the tension first.

---

## 1. What this project is

A **personal job-search web app with multi-account login**: job postings are
a shared catalog, but everything personal (resumes, applications, cover
letters, saved location) is scoped to the owning user account:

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
| Auth | Custom email/password (bcryptjs + DB sessions) | Chosen over NextAuth for full control with credentials/JWT-free server sessions; httpOnly cookie, SHA-256-hashed token at rest. Middleware is only a coarse gate — `getCurrentUser()` validates in every page/route. |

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
- **Auth (added 2026-12-11)**: email/password accounts; latest resume *per
  user* drives that user's scoring. `userId` columns are nullable only as a
  transition so pre-auth rows can be claimed by the first registered user —
  all queries still scope strictly by `userId`; tighten to required after
  the legacy claim has happened everywhere.

## 3. Repository map

```
prisma/
  schema.prisma        Models: Job, Resume, Application, IngestionRun, SearchProfile
  seed.mjs             4 sample jobs (source="seed") + labelled sample resume
src/
  lib/
    db.ts              PrismaClient singleton
    resumes.ts         getActiveResume(userId): starred resume, else latest upload
    geo.ts             haversine + Nominatim geocoding (cached, paced 1 req/s)
    auth.ts            bcrypt hashing + DB sessions (see §4); cookie.ts = cookie name (edge-safe)
    extract.ts         shared PDF/TXT upload extraction (unpdf), UploadError
    level.ts           detectLevel(title) + LEVEL_FILTERS for the Jobs UI
    dedup.ts           titleKeyOf/companyKeyOf/isDuplicateOf/findDuplicateOf
    resumeAdvice.ts    analyzeResume(resume, scoredJobs) -> prioritised suggestions
    coverLetter.ts     tailorCoverLetter(template, job, match, resumeSkills?)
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
      jsearch.ts       JSearch via RapidAPI (Google Jobs; default country ca,
                       JSEARCH_COUNTRY override); needs RAPIDAPI_KEY env,
                       sources jsearch-linkedin etc. (Adzuna adapter removed
                       2026-12-12 at user choice — no free calls)
      html.ts          Shared portal helpers: headers, fetchHtml, clean/decode, salary,
                       segmentBy, getSearchQueries() (JOB_SEARCH_KEYWORDS env)
      index.ts         SOURCES registry — register new adapters here
  app/
    page.tsx           Dashboard: counts, top matches, latest postings, Fetch button
    jobs/page.tsx      Job list: search q, remote-only, sort newest|match
    jobs/[id]/page.tsx Job detail + gap analysis + Save & track
    resume/page.tsx    Resume form + saved resumes + best matches
    applications/page.tsx  Pipeline board grouped by status
    cover-letters/page.tsx Upload/paste forms + saved letters
    login/page.tsx, register/page.tsx  Auth forms (components/AuthForm.tsx)
  middleware.ts          Edge login gate (cookie presence only)
  scripts/backfill-jobs.mjs  Backfill level/keys + mark duplicates on existing jobs
    api/health/route.ts          GET liveness + DB check
    api/jobs/route.ts            GET jobs (+ match vs latest resume)
    api/ingest/route.ts          POST {source?, location?} ingest one/all sources (maxDuration 300)
    api/location/route.ts        GET/POST/DELETE the saved location label (default SearchProfile)
    api/location/ip/route.ts     GET IP-based location suggestion (ipapi.co; private IPs → located:false)
    api/locations/route.ts       GET ?q= catalog location suggestions (prefix matches first)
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
- `SearchProfile`: per-user; default profile's first `locations[0]` is the saved-location label used as ingestion fallback.
- `User`/`Session`: accounts; only SHA-256 token hashes stored. First registered user claims all `userId = null` legacy rows.
- `CoverLetter`: per-user template text (PDF/TXT upload or paste), tailored per job by `src/lib/coverLetter.ts`.
- `Job.level` (detected at ingestion from title), `titleKey`/`companyKey` (dedup), `duplicateOfId` (null = canonical; duplicates hidden by default, never deleted), `latitude/longitude` (from source or Nominatim geocoding, cached).
- `GeocodedLocation`: Nominatim geocode cache by normalised label (`found=false` = definitive negative cache; transient failures are never cached). `SearchProfile.latitude/longitude` hold the user's saved centre coordinates when known.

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
- **Auth**: `src/lib/auth.ts` — bcrypt(12), random session token (only its
  SHA-256 hash in DB, 30-day expiry), httpOnly/SameSite=Lax cookie (`Secure`
  in production). `src/middleware.ts` only checks cookie *presence*;
  every page/route calls `getCurrentUser()` and scopes queries by `userId`.
  Ingestion is authenticated too, so its location fallback uses the *caller's*
  profile. Registration is open to anyone who can reach the site.
- **Duplicates**: at ingestion, new postings are checked via
  `findDuplicateOf` (exact title/company keys, URL equality, or title
  Jaccard ≥ 0.85 + company match, with location compatibility) and marked
  `duplicateOfId` → earliest canonical posting. Listings exclude duplicates
  by default; `?duplicates=include|only` (API + Jobs page) reveals them.
  `scripts/backfill-jobs.mjs` applies level/keys/dedup to legacy rows
  (its logic mirrors `level.ts`/`dedup.ts` — keep in sync).
- **Level filter**: `detectLevel(title)` only (descriptions are too loose);
  filter via Jobs page select or `/api/jobs?level=senior` etc.
- **Resume advice**: rule-based `analyzeResume` on the Resume page —
  quantified impact, weak phrasing, sections, contact, length, plus skills
  missing across best-matching postings. No LLM involved.
- **Cover letters**: template uploaded like a resume (shared `extract.ts`);
  tailoring substitutes `{{company}}`/`{{title}}`/`{{hiringManager}}`/`{{skills}}`
  and bracket placeholders, personalises generic greetings, and inserts a
  paragraph naming skills the posting asks for that the resume evidences
  (plus description skills evidenced by the resume). It never claims
  missing skills — those are reported separately in the UI.
- **Active resume selection**: one resume per user may be `isDefault`
  (starred) and drives all scoring (`getActiveResume`); new uploads only
  auto-star when no starred resume exists. Resume page shows per-resume
  best/top-10-average match stats + a Recommended badge (highest top-10
  average); job pages show the best resume *for that job* when you have
  several. DELETE removes a resume (promoting the latest remaining to
  starred if needed; applications keep their score snapshot).
- **Fetch volume / deep pagination**: paginated sources loop pages until
  a page is entirely known locally, entirely older than the fetch window
  (`JOB_FETCH_WINDOW_DAYS`, default 7), empty, or the per-source cap —
  so repeat fetches cheaply stop at the frontier while first fetches go
  deep. JSearch: cursor loop, ≤10 pages/query (`JSEARCH_NUM_PAGES`), server
  `date_posted` mirrors the window. SerpApi: `next_page_token` loop, ≤5
  pages/query (`SERPAPI_NUM_PAGES`; early-stop verified: 20 fetched/0 new).
  LinkedIn: `start` offsets by 10 up to 100/query (enrichment capped at 25;
  later-page errors keep collected jobs). RemoteOK/Arbeitnow: single-page
  boards (Arbeitnow's 300/page ≈ 3 hours of postings — deep paging there is
  pointless), window-filtered by `postedAt`. Jobs API limit default 100 /
  max 500; Jobs page shows up to 500.
- **Location suggestions & sorting**: `LocationInput` (client) merges
  catalog locations (`/api/locations`, DB labels as stored) with live
  Nominatim place results normalised to "City, Country"; used in the Jobs
  filter and the dashboard manual-location form. Jobs sort supports
  `sort=location` (label A–Z, nulls last, API + page) alongside date/match.
- **Distance filters/sort**: `within=<km>` stages (20/50/100/250 in UI) and
  `sort=distance` resolve the centre from the user's saved profile
  (`resolveUserCenter`: stored coords, else geocode the label via cached
  Nominatim — Photon times out from our Docker network, verified
  2026-12-12). Job coordinates come from JSearch natively or ingestion-time /
  on-demand cached geocoding (`ensureJobCoords`). Remote jobs without a
  locatable place are included at any distance with `distanceKm: null`.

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
- **Deleting a user cascades to their personal rows.** If a throwaway test
  account was the *first* registered user, it will have claimed legacy
  `userId = null` rows (incl. the owner's real resume) — `UPDATE ... SET
  "userId"=NULL` for those rows *before* deleting the user, or they are
  cascade-deleted. (Learned 2026-12-12 the hard way; recovered from session
  output and restored.)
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
- Scheduled fetching: ingestion requires a session (401 unauthenticated), so
  the old cron curl no longer works — use the UI Fetch button until API-token
  auth exists (roadmap). Register the first account promptly after deploying;
  registration is open to anyone who can reach the site.

## 7. Security posture — important

- **Authentication exists** (email/password, bcrypt(12), server-side sessions
  with hashed tokens, httpOnly cookies). Every personal-data query MUST scope
  by `userId` from `getCurrentUser()` — never trust client-supplied user ids.
  Job postings/ingestion runs are the shared catalog (global by design);
  ingestion itself requires a session. Known gaps: no password reset/email
  verification, no login rate-limiting, registration open to anyone who can
  reach the URL — register your own account first on a fresh deploy.
- Secrets live only in `.env` (gitignored — verify it's never committed).
  A local `.env` with the placeholder password from `.env.example` may exist
  on the dev machine; the VPS `.env` must have its own strong `POSTGRES_PASSWORD`.
- Postgres stays unpublished (compose has no `db` ports) — keep it that way.
- Outbound calls: ingestion sources, SerpApi/Adzuna APIs, ipapi.co (IP
  suggestion), and browser-side BigDataCloud reverse-geocoding. No
  analytics/trackers. Stored resume/cover-letter text stays server-side.

## 8. Conventions in this codebase

- **Server Components fetch Prisma directly** and pages exporting DB queries
  set `export const dynamic = "force-dynamic"` so builds never need a DB
  (Dockerfile supplies a dummy `DATABASE_URL` at build time for safety).
- **Client components only where interaction is needed** (`"use client"` in
  `src/components/*Button.tsx`, `ResumeForm.tsx`, `StatusSelect.tsx`); they
  call the API routes and `router.refresh()`.
- **Tailwind styling**: stone/white palette, emerald = good match/apply,
  amber = warning/gaps. Solid colours only — no gradients.
- **Per-user scoping is mandatory**: personal tables (Resume, Application,
  CoverLetter, SearchProfile) always filter by the session user's id;
  ownership checks return 404 (not 403) for other users' rows.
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
- **JSearch Canada source (2026-12-12)**: replaces Adzuna (removed at user
  choice — no free calls). Official RapidAPI Basic tier is $0/200 req/mo;
  `country=ca` default, place appended to query text, direct apply links
  preferred, sources `jsearch-{publisher}`. Build passes; missing-key path
  verified live (`adzuna` now returns "Unknown source"). Live tests after
  the user added a key: Toronto, Canada → 20 fetched (Liberty Mutual Canada,
  Randstad Canada, RBC samples); saved-location fallback (Austin, TX)
  verified; Berlin returned 0 jobs from JSearch (English query/de market);
  Vancouver, Canada → 20 fetched, all Vancouver, BC samples (Apple, Clio,
  Nutanix, Randstad Canada).
  Country is derived from the effective location via `lib/country.ts`
  (Intl region names + CA provinces/US states/aliases), no env setting;
  RapidAPI sunset `/search` ("Endpoint does not exist") — adapter uses
  `/search-v2` (`data.jobs` envelope), verified live.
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
- **Auth + dedup + level + advice + cover letters (2026-12-11)**: verified
  live with two throwaway accounts — unauthenticated API 401 / page redirect;
  wrong password 401; resumes/location/applications fully isolated (user B
  sees none of A's data, PATCH on A's application → 404); PDF upload per user;
  cover-letter upload + tailoring works (placeholders replaced, greeting
  personalised, matched-skills paragraph inserted where applicable, missing
  skills reported but never claimed). Backfill over 449 existing jobs marked
  2 real cross-source duplicates; `?duplicates=only` and `?level=senior`
  verified. Resume advice section renders prioritised suggestions. Test
  accounts/data removed afterwards; the owner's real pre-auth resume was
  preserved unclaimed so their first real registration claims it (plus the
  sample resume). Entrypoint `db push` now uses `--accept-data-loss`.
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

1. **Auth hardening**: password reset/email verification, login rate-limiting,
   optional invite-only registration, and API tokens for scheduled ingestion.
2. **Resume upload**: PDF/TXT upload with server-side extraction (unpdf) is in.
   Still possible: DOCX support and OCR for scanned/image-only PDFs.
3. **LLM tailoring**: per-job resume advice (bullet rewrites, keywords) via an
   LLM API; extend `MatchReport`, don't replace its shape. Needs user's API key/config.
4. **More sources**: LinkedIn/Indeed/Glassdoor adapters added (direct scrapers
   usually bot-blocked; SerpApi Google Jobs is the reliable route — needs the
   user's free `SERPAPI_KEY`). Still possible: Adzuna, USAJobs, employer
   Greenhouse/Lever boards (some need API keys — ask user). Canadian
   shortlist (researched 2026-12-11, corrected 2026-12-12): **Adzuna CA**
   adapter was added, but the user reports Adzuna has no free API calls —
   treat earlier "free tier" blog claims as unreliable; adapter stays dormant
   unless keys are ever set. Free alternatives researched 2026-12-12:
   **JSearch** (`country=ca` explicitly supported; RapidAPI Basic verified
   $0 = 200 req/mo hard cap on the official pricing page) is the top Canada
   pick despite overlapping SerpApi's Google-Jobs index; **Himalayas** is
   genuinely free/no-key (remote roles incl. Canada-eligible, attribution
   required); **Careerjet** CA publisher API is free-keyed but its terms
   expect live visitor searches, conflicting with our store-and-match model;
   Jooble CA free key reportedly caps at 500 requests *lifetime*. Job Bank
   open data remains a poor fit (monthly ~52 MB TSV, ~1 month lag, no apply
   URLs/descriptions). Eluta/Jobillico/Workopolis/Indeed.ca etc. have no
   public API.
5. **In-app scheduling + alerts** ("N new jobs ≥80% match"), and email/webhook notifications if wanted.
6. **Smarter recommendations**: embeddings/`pgvector`, salary/location filters, saved searches (`SearchProfile` exists).
7. **Prisma migrations**: replace entrypoint `db push` with `migrate deploy` once schema settles.
8. ESLint config if/when linting is wanted (`ignoreDuringBuilds` currently on).

## Instruction & decision log

_Newest first. Add an entry for every new user instruction, and update the
sections above to match._

- **2026-12-12 — Job description formatting fixed (user report).** Stored
  descriptions had been flattened to single paragraphs (old stripHtml
  collapsed all whitespace; 0/1062 had newlines) and double-encoded
  Arbeitnow HTML (`&lt;p&gt;…`) survived as literal tags. → `htmlToText` in
  sources/types.ts now preserves structure (block tags/<br> → breaks,
  `<li>` → bullets, full entity decoding, run-in heading splitting) with a
  second pass when decoded markup remains; job detail renders paragraphs.
  Backfill script's plain-text repair gained the same HTML/entity handling
  (two passes). Verified: 904+ descriptions with paragraph breaks, 799 with
  bullets, 0 with tags/entities (was 64); RemoteOK/Arbeitnow/JSearch
  re-ingested with the new formatter.
- **2026-12-12 — Distance stages + nearest sort (user's request).** User
  preferred distance stages (20/50/100/250 km) over plain alphabetic sort.
  → Jobs gain latitude/longitude (JSearch-native, else cached Nominatim
  geocoding at ingestion/on-demand/backfill; Photon was tried first but
  times out from the Docker network — Nominatim verified, paced 1 req/s,
  transient failures never cache-poison). `within=<km>` + `sort=distance`
  in page/API resolve the centre from the saved profile; remote jobs
  without a locatable place pass any radius with `distanceKm: null`.
  Backfill geocoded 213/241 distinct catalog locations. Verified live:
  Vancouver centre resolved exactly, nearest-first ordering holds,
  `within=20` returned only ≤11 km jobs plus remotes, page badges/notice OK.
  Temp test user deleted afterwards; owner's account/resume untouched.
- **2026-12-12 — Location suggestions + sort by location (user's request).**
  → New `GET /api/locations?q=` (distinct catalog locations, prefix matches
  first) and reusable client `LocationInput` merging catalog suggestions with
  live Nominatim places ("City, Country"), wired into the Jobs filter
  (replacing the datalist) and the dashboard manual-location form. Jobs
  sort gains `location` (A–Z, nulls last) in page + API (`sort=match` also
  added to the API). Verified live: q=Ber/Van suggestion lists, DB-ordered
  A–Z sequence, sort option selected in page HTML, Nominatim field shape.
  Temp test user deleted afterwards; owner's account/resumes untouched.
- **2026-12-12 — Deep pagination to window/frontier (user's request).** User
  asked how far pages can go and suggested date-sorted fetching back ~1 week
  or until every job is a duplicate. → Added `FetchPageContext` (cutoff +
  known-check) threaded through ingestion; JSearch cursor loop (≤10
  pages/query, `date_posted` from window, partial results kept on later-page
  errors), SerpApi token loop (≤5/query, early-stop verified), LinkedIn
  offsets by 10 to 100/query (429 observed — deep loop unverified live this
  run), RemoteOK/Arbeitnow window filtering (Arbeitnow intentionally stays
  single-page: ~300 jobs/3h firehose). Fixed epoch-seconds parsing for
  Arbeitnow `created_at` (was landing in 1970). Verified live: JSearch
  Vancouver 68 new, Toronto 173 new (first deep fetch; ~25 credits total
  across tests), SerpApi Vancouver early-stop (20 fetched, 0 created, 2
  searches). Tradeoff noted: the 7-day window (tunable via
  JOB_FETCH_WINDOW_DAYS) means older-but-still-open postings are never
  fetched.
- **2026-12-12 — Resume deletion/selection/recommendation + larger fetches
  (user's request).** → DELETE/PATCH `/api/resumes/[id]` (owner-only; delete
  promotes latest remaining to active), starred `isDefault` active-resume
  model via `getActiveResume` everywhere scoring happens (new uploads
  auto-star only when none starred), Resume page per-resume stats +
  Recommended badge, job-page best-resume-for-this-job with per-resume save.
  Volume: JSearch 3 pages/query, SerpApi up-to-3-page token loop, LinkedIn
  2 start offsets (enrichment capped 25), Jobs API limit 100/500. Verified
  live with a temp account: upload×2 (first auto-starred), PATCH switch
  changed 72 job scores, Recommended/stats/actions rendered, delete
  promoted the remaining resume. Pagination: JSearch Vancouver fetched 52,
  SerpApi 55 (both created all-new); LinkedIn hit 429 (unverified volume).
  Temp account deleted after; owner's real account (registered meanwhile)
  untouched — their real resume was set active at their account level.
- **2026-12-12 — Vancouver JSearch test at user's request.** User noted
  keeping the first-user claim isn't important to them (they hold their own
  resume copy); claim logic retained anyway as a harmless safeguard — test
  accounts are still cleaned up by unclaiming legacy rows first. → Verified
  `location="Vancouver, Canada"`: 20 fetched/created, samples all Vancouver,
  BC (Apple Software Engineer ADX, Clio Front-End Infrastructure, Nutanix,
  Randstad Canada, Swim Recruiting). Temp user deleted after unclaiming;
  both resumes intact and unclaimed. (2 API credits used.)
- **2026-12-12 — JSearch country derived from user location (user request,
  key added).** User added RAPIDAPI_KEY and asked that country come from the
  user's location, not an env value, before testing. → Added
  `src/lib/country.ts` (Intl region names + aliases + CA provinces/US states);
  JSearch now derives `country` from the effective (explicit or saved)
  location, falling back to `ca`; removed `JSEARCH_COUNTRY` env. Testing
  found RapidAPI sunset `/search` (404 "Endpoint '/search' does not exist") —
  migrated adapter to `/search-v2` (`data.jobs` envelope), verified live:
  Toronto → 20 jobs (Liberty Mutual Canada, Randstad Canada, RBC samples),
  saved Austin, TX fallback → 20, Berlin → 0 (de market/English query).
  **Incident:** cleanup of an earlier temp test user cascade-deleted the
  owner's real resume (that account had claimed it as first user). Recovered
  the full text from saved session output, repaired encoding, restored via
  API (same 17 skills), reseeded the sample, and documented the gotcha in §5.
  No test users remain; both resumes are unclaimed for the owner's first
  real registration.
- **2026-12-12 — JSearch Canada added; Adzuna removed (user's choices).**
  User chose "JSearch Canada" and "Remove it" (Adzuna). → Implemented
  `jsearch.ts` (RapidAPI Google Jobs; `country=ca` default, place-in-query,
  `apply_options`-style direct links via `job_apply_link`, publisher-based
  source names, 1 credit/query at 1 page), wired `RAPIDAPI_KEY`/
  `JSEARCH_COUNTRY` through `.env.example` + Compose, and deleted the Adzuna
  adapter/env/docs. Verified: build passes, missing-key ingest fails
  gracefully with instructions, `source=adzuna` now returns "Unknown source";
  temp test user deleted afterwards. Live Canada fetch test pending the user
  subscribing to JSearch Basic (free) and adding RAPIDAPI_KEY to `.env`.
- **2026-12-12 — Pushback standing instruction + Adzuna "free" correction +
  free-source research.** User: (a) Adzuna has no free API calls — find a free
  one; (b) agents must push back when a request conflicts with previous
  decisions so the user can see it. → Added pushback rule to the standing
  instruction (item 5). Corrected our docs: the Adzuna adapter remains but is
  dormant (earlier secondary sources claiming a free tier were wrong/
  misleading — user firsthand report wins). Researched free Canada-capable
  options against official pricing/docs: **JSearch** (RapidAPI Basic verified
  $0/200 req/mo hard cap; `country=ca` explicitly supported — recommended,
  though it overlaps SerpApi's Google-Jobs index with a separate quota pool),
  **Himalayas** (free, no key, remote incl. Canada-eligible), **Careerjet**
  (free publisher key, en_CA — but live-visitor-search terms conflict with
  our DB-storage model), **Jooble** (free key, reported 500 lifetime cap —
  conflicts with sustainable fetching). Job Bank pushback stands (free but
  monthly/stale/no apply links). Replacement choice put to the user.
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
- **2026-12-11 — Multi-user auth, dedup, level filter, resume advice, cover
  letters (five features at user's request).** → (1) Login: bcrypt + DB
  sessions, middleware gate, all personal data scoped per user, first user
  claims legacy rows; ingestion authenticated (cron needs API token — roadmap).
  (2) Duplicates: ingestion marks cross-source copies `duplicateOfId` →
  earliest canonical (title/company keys + fuzzy/location rules); hidden by
  default, auditable via `?duplicates=only/include` in UI+API; backfill
  script for legacy rows (449 jobs → 2 marked). (3) Level: title-based
  detection at ingestion + Jobs/API filter (intern…executive, unspecified).
  (4) Resume advice: rule-based prioritised suggestions on the Resume page
  (impact metrics, phrasing, sections, contact, length, missing target-job
  skills). (5) Cover letters: PDF/TXT/paste upload (shared extractor),
  per-job tailoring on job pages (placeholders, greeting, evidenced-skills
  paragraph; missing skills surfaced, never claimed). Verified end-to-end
  with two throwaway accounts, then cleaned up (owner's real resume preserved
  unclaimed for their first registration).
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
