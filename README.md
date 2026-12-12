# Job Aggregator

A personal job-search web app: it aggregates postings from multiple sources,
scores them against your resume, explains **which skills you're missing**, and
tracks your applications through a pipeline (saved → applied → interviewing → offer).

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **Next.js 15 + React 19 + TypeScript** | One full-stack app: pages + API routes, no separate backend to deploy |
| Styling | **Tailwind CSS v4** | Fast, utility-first, no CSS build config to babysit |
| Database | **PostgreSQL 16 + Prisma 6** | Relational model fits jobs/resumes/applications; full-text search and `pgvector` are available later without changing DB |
| Deployment | **Docker Compose** | `app` + `db` on any VPS with 2 commands; the DB is never exposed to the internet |
| Auth | **Custom email/password** | bcrypt(12) hashes, httpOnly session cookie (SHA-256-hashed tokens server-side), middleware gate; personal data scoped per user in every query |

Accounts are required: job postings are a shared catalog, but resumes,
applications, cover letters and saved locations are private per user.
(The first registered user claims any pre-existing sample/legacy data.)

## Quick start (Docker — recommended everywhere, incl. laptop)

```bash
cp .env.example .env          # then edit POSTGRES_PASSWORD
docker compose up --build     # builds app, starts Postgres, applies schema
```

Open http://localhost:3000 — you'll be redirected to **`/login`**. Create an account at `/register` first
(the first registered user claims any pre-existing sample/legacy data). Everything except login/register/health requires a session.

Then:

1. Optionally set your location on the dashboard (**Detect my location** via browser, IP suggestion, or manual entry) so portal fetches bias near you. Then click **Fetch latest jobs** (RemoteOK, Arbeitnow, LinkedIn, and — with `SERPAPI_KEY` set — Google Jobs aggregating LinkedIn/Indeed/Glassdoor), or seed samples:
   `docker compose run --rm app node prisma/seed.mjs`
2. Go to **Resume**, upload your resume as a PDF/TXT (text is extracted server-side) or paste its text, save. Keep multiple tailored versions if you like: star one as **active** (drives all scoring), delete old ones, and see a Recommended badge + per-resume match stats.
3. **Jobs** now show match %; open one to see matched vs missing skills, and save it to track.

## Deploying on your VPS

```bash
git clone https://github.com/eltontiet/job-aggregator.git && cd job-aggregator
cp .env.example .env && nano .env                            # strong POSTGRES_PASSWORD
docker compose up -d --build
docker compose logs -f app                                   # check it booted
curl localhost:3000/api/health                               # {"ok":true,"db":"up",...}
```

Notes:

- **Updates:** `git pull && docker compose up -d --build`. The entrypoint runs
  `prisma db push` on start, so schema changes apply automatically (fine pre-1.0;
  switch to `prisma migrate deploy` once the schema settles).
- **Backups:** the DB lives in the `pgdata` Docker volume. Back it up with e.g.
  `docker compose exec db pg_dump -U jobagg jobagg > backup.sql`.
- **HTTPS / domain:** put Caddy or Nginx in front of port 3000. Minimal Caddyfile:
  ```
  jobs.example.com {
      reverse_proxy localhost:3000
  }
  ```
  (Caddy fetches a Let's Encrypt cert automatically.)
- **Scheduled fetching:** ingestion now requires an authenticated session, so the old unauthenticated cron curl returns 401. Use **Fetch latest jobs** in the UI; unattended scheduling needs a session cookie or a future API token (see roadmap).

> Authentication is built in (see Stack table) — register your account before
> sharing the URL, since registration is open to anyone who can reach the site.
> Keep HTTPS on (cookies are `Secure` in production) and Postgres unpublished.

## Local development without Docker (optional)

Requires **Node ≥ 20** (`.nvmrc` pins 22) and a reachable Postgres.
Your current machine's Node 16 is too old for Next 15 — either use Docker above,
or install Node 22 LTS.

```bash
npm install
cp .env.example .env        # set DATABASE_URL to your Postgres (host: localhost)
npx prisma db push
npm run db:seed             # optional sample data
npm run dev                 # http://localhost:3000
```

## Project map

```
prisma/schema.prisma          Job, Resume, Application, IngestionRun, SearchProfile
prisma/seed.mjs               sample jobs + sample resume for an instant demo
src/lib/db.ts                 Prisma singleton
src/lib/resumes.ts            active-resume resolution (starred, else latest)
src/lib/auth.ts               bcrypt passwords + DB sessions (hashed tokens, httpOnly cookie)
src/lib/cookie.ts             session cookie name (edge-safe)
src/lib/level.ts              role-level detection (intern…executive) + filter options
src/lib/dedup.ts              cross-source duplicate detection (title/company keys)
src/lib/resumeAdvice.ts       rule-based resume improvement suggestions
src/lib/coverLetter.ts        placeholder + matched-skills cover-letter tailoring
src/lib/extract.ts            shared PDF/TXT upload text extraction (unpdf)
src/middleware.ts             login gate (cookie presence; real validation in lib/auth.ts)
scripts/backfill-jobs.mjs     backfill level/dedup keys on existing postings
src/lib/sources/              ingestion adapters (NormalizedJob) — add new boards here
  remoteok.ts, arbeitnow.ts   working keyless sources
  linkedin.ts                 LinkedIn public guest search (+ JSON-LD descriptions)
  indeed.ts, glassdoor.ts     best-effort direct scrapers (usually bot-blocked, see below)
  serpapi.ts                  Google Jobs via SerpApi: aggregates LinkedIn/Indeed/
                              Glassdoor reliably; needs a free SERPAPI_KEY in .env
  jsearch.ts                  JSearch via RapidAPI (Google Jobs incl. LinkedIn/
                              Indeed/Glassdoor); country derived from the user's
                              location (lib/country.ts); needs a free RAPIDAPI_KEY
                              (Basic plan, 200 req/mo) in .env
src/lib/ingest.ts             fetch → upsert (dedup on source+externalId) → log run
src/lib/skills.ts             skill vocabulary + extractSkills()
src/lib/matching.ts           rule-based match scoring → MatchReport
src/app/api/                  health, jobs, ingest, resumes, applications
src/app/                      Dashboard, Jobs (+detail with gap analysis),
                              Resume, Applications pipeline board
Dockerfile / docker-compose.yml / docker-entrypoint.sh
```

## How matching works today (v1)

`scoreJobAgainstResume()` is deliberately simple and explainable: 60% from the
job's tags found in your resume, 40% from known skills mentioned in the posting
text. It returns `matchedSkills`, `missingSkills` and a plain-English summary,
shown on each job page as concrete resume advice ("Missing: kubernetes, terraform").

## Roadmap — good next prompts

1. **Auth hardening**: password reset / email verification, login rate-limiting,
   and API tokens (so ingestion can be scheduled unattended again). Core login is in.
2. **Resume upload**: PDF/TXT upload with server-side text extraction is in
   (max 10 MB; scanned/image-only PDFs fall back to paste). Still possible: DOCX and OCR.
3. **LLM tailoring**: per-job suggestions (bullet rewrites, keywords to add) via an
   LLM API — the `MatchReport` shape is designed to be extended, not replaced.
4. **More sources**: LinkedIn/Indeed/Glassdoor adapters are in — note the direct
   scrapers are often bot-blocked (403 from most IPs, nearly always from VPS
   datacenter IPs), which is why the SerpApi Google Jobs source exists as the
   reliable route to those portals. Still possible: Adzuna, USAJobs, company
   Greenhouse/Lever boards (implement `JobSource`, register in `index.ts`).
   Canada coverage comes from JSearch (`country=ca`, free RapidAPI Basic tier)
   and SerpApi; the earlier Adzuna adapter was removed (no free API calls).
5. **Scheduled ingestion inside the app** + alerts ("3 new jobs ≥80% match").
6. **Smarter recommendations**: embedding-based matching (`pgvector`), salary/location filters,
   saved searches (the `SearchProfile` model is already there).
7. **Prisma migrations** once the schema stabilises, replacing `db push` in the entrypoint.

## API summary

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | liveness + DB check |
| `POST /api/auth/register\|login\|logout`, `GET /api/auth/me` | accounts & sessions (all other APIs require a session) |
| `GET /api/jobs?q=&location=&level=&source=&remote=true&within=<km>&duplicates=exclude\|include\|only&sort=date\|location\|match\|distance&limit=` | jobs with match vs your active resume; duplicates hidden by default; `within` stages (20/50/100/250 km) and distance sort use your saved location (remote jobs included at any distance) |
| `POST /api/ingest` `{source?, location?}` | fetch & upsert from all/one source, optionally biased to a location (falls back to the saved location) |
| `GET/POST/DELETE /api/location` | get/set/clear your saved location label |
| `GET /api/location/ip` | approximate location suggestion from the request IP (confirm in UI before use) |
| `GET /api/locations?q=` | location suggestions from stored postings (prefix matches first); UI merges live place results |
| `POST /api/resumes` `{name?, rawText}` or multipart `{file, name?}` | save resume (pasted text, or PDF/TXT upload), auto-detect skills |
| `PATCH /api/resumes/:id` `{isDefault:true}` / `DELETE /api/resumes/:id` | make a resume the active one / delete a saved resume |
| `POST /api/cover-letters` (JSON or multipart) / `POST /api/cover-letters/tailor` `{jobId}` | save a cover letter template; generate a per-job tailored draft |
| `POST /api/applications` `{jobId}` / `PATCH /api/applications/:id` `{status}` | track & move applications |
