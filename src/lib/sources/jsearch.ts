import { countryFromLocation } from "../country";
import { extractSkills } from "../skills";
import { getSearchQueries, shouldStopPaging } from "./html";
import { stripHtml, toDate, type FetchPageContext, type JobSource, type NormalizedJob } from "./types";

interface JSearchJob {
  job_id?: string;
  job_title?: string;
  employer_name?: string;
  job_publisher?: string;
  job_description?: string;
  job_apply_link?: string;
  job_google_link?: string;
  job_is_remote?: boolean;
  job_posted_at_datetime_utc?: string;
  job_location?: string;
  job_country?: string;
  job_city?: string;
  job_state?: string;
  job_employment_type?: string;
  job_min_salary?: number;
  job_max_salary?: number;
  job_latitude?: number;
  job_longitude?: number;
}

interface JSearchResponse {
  status?: string;
  // /search-v2 envelope: { data: { jobs: [...], cursor } } (legacy /search: data: [...]).
  data?: JSearchJob[] | { jobs?: JSearchJob[]; cursor?: string };
  message?: string;
}

const CURRENCY_BY_COUNTRY: Record<string, string> = {
  ca: "CAD",
  us: "USD",
  gb: "GBP",
  uk: "GBP",
  de: "EUR",
  fr: "EUR",
  au: "AUD",
  nz: "NZD",
  in: "INR",
};

/**
 * JSearch via RapidAPI (Google for Jobs data: LinkedIn, Indeed, Glassdoor,
 * ZipRecruiter, ...). This replaces the Adzuna adapter — Adzuna has no free
 * API calls (per owner check 2026-12-12), whereas JSearch's RapidAPI Basic
 * plan is genuinely free: $0, 200 requests/month hard cap, no card
 * (verified on the RapidAPI pricing page). Unlike SerpApi's location
 * parameter (US-centric; Berlin returned no results), JSearch takes an
 * explicit `country` code plus the place in the query text.
 *
 * Requires a free RapidAPI key in RAPIDAPI_KEY after subscribing to the
 * JSearch Basic plan. The search country is derived from the user's
 * effective location (see lib/country.ts) — no static env setting; when no
 * location is known it falls back to "ca" (Canada-first by design).
 *
 * Pagination: cursor-based, 1 credit per page (10 jobs). Pages are fetched
 * until the page context says stop (all known locally / older than the
 * fetch window) or JSEARCH_NUM_PAGES (default 10) — so repeat fetches cost
 * ~1 credit per query once the frontier is reached. `date_posted` mirrors
 * the fetch window (default 7 days -> "week").
 * Postings keep their originating portal in the source name
 * ("jsearch-linkedin", "jsearch-indeed", ...) like the SerpApi source.
 */
export const jsearchSource: JobSource = {
  id: "jsearch",
  label: "JSearch (Google Jobs, RapidAPI)",
  async fetchJobs(location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]> {
    const apiKey = process.env.RAPIDAPI_KEY;
    if (!apiKey) {
      throw new Error(
        "RAPIDAPI_KEY is not set — subscribe to the free JSearch Basic plan at rapidapi.com (200 req/mo) and add the key to .env",
      );
    }

    const country = countryFromLocation(location) ?? "ca";
    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    const maxPages = Math.min(Math.max(parseInt(process.env.JSEARCH_NUM_PAGES || "10", 10) || 10, 1), 10);
    const windowDays = pageContext
      ? Math.max(1, Math.ceil((Date.now() - pageContext.cutoff.getTime()) / 86400000))
      : 7;
    const datePosted = windowDays <= 1 ? "today" : windowDays <= 3 ? "3days" : windowDays <= 7 ? "week" : windowDays <= 30 ? "month" : "all";

    for (const query of getSearchQueries()) {
      const place = location ?? (country === "ca" ? "Canada" : undefined);
      const fullQuery = place ? `${query} in ${place}` : query;

      let cursor: string | undefined;
      let collectedThisQuery = 0;

      for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
        const pageJobs: NormalizedJob[] = [];
        try {
          // NOTE: RapidAPI sunset the legacy /search endpoint (returns
          // "Endpoint '/search' does not exist"); /search-v2 is current.
          const params = new URLSearchParams({
            query: fullQuery,
            num_pages: "1",
            country,
            date_posted: datePosted,
          });
          if (cursor) params.set("cursor", cursor);

          const response = await fetch(`https://jsearch.p.rapidapi.com/search-v2?${params}`, {
            headers: {
              "X-RapidAPI-Key": apiKey,
              "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
            },
            next: { revalidate: 0 },
          });
          if (!response.ok) {
            throw new Error(
              `JSearch responded HTTP ${response.status}` +
                (response.status === 429 ? " (free-plan quota of 200 req/mo likely exhausted)" : ""),
            );
          }

          const payload = (await response.json()) as JSearchResponse;
          if (payload.status && payload.status !== "OK") {
            throw new Error(`JSearch error: ${payload.message ?? payload.status}`);
          }

          const jobList = Array.isArray(payload.data) ? payload.data : payload.data?.jobs ?? [];
          cursor = Array.isArray(payload.data) ? undefined : payload.data?.cursor;

          for (const job of jobList) {
            if (!job.job_id || !job.job_title) continue;
            const url = job.job_apply_link || job.job_google_link;
            if (!url) continue;

            const publisher = (job.job_publisher ?? "").toLowerCase();
            const source = publisher.includes("linkedin")
              ? "jsearch-linkedin"
              : publisher.includes("indeed")
                ? "jsearch-indeed"
                : publisher.includes("glassdoor")
                  ? "jsearch-glassdoor"
                  : publisher.includes("ziprecruiter")
                    ? "jsearch-ziprecruiter"
                    : "jsearch";
            const dedupKey = `${source}:${job.job_id}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);

            const description = stripHtml(job.job_description);
            const locationLabel =
              job.job_location || [job.job_city, job.job_state, job.job_country].filter(Boolean).join(", ") || undefined;

            pageJobs.push({
              source,
              externalId: job.job_id,
              title: job.job_title,
              company: job.employer_name ?? "Unknown company",
              location: locationLabel,
              latitude: Number.isFinite(job.job_latitude) ? job.job_latitude : undefined,
              longitude: Number.isFinite(job.job_longitude) ? job.job_longitude : undefined,
              remote: Boolean(job.job_is_remote) || /remote/i.test(job.job_title) || /remote/i.test(locationLabel ?? ""),
              type: job.job_employment_type?.toLowerCase() || undefined,
              description,
              url,
              salaryMin: job.job_min_salary ? Math.round(job.job_min_salary) : undefined,
              salaryMax: job.job_max_salary ? Math.round(job.job_max_salary) : undefined,
              currency: CURRENCY_BY_COUNTRY[country],
              tags: extractSkills(`${job.job_title} ${description}`),
              postedAt: toDate(job.job_posted_at_datetime_utc),
            });
          }
        } catch (error) {
          // Keep earlier pages' jobs if a later page fails (e.g. quota/429).
          if (collectedThisQuery > 0) break;
          throw error;
        }

        jobs.push(...pageJobs);
        collectedThisQuery += pageJobs.length;

        if (await shouldStopPaging(pageJobs, pageContext)) break;
        if (!cursor) break;
      }
    }

    return jobs;
  },
};
