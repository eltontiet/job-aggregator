import { extractSkills } from "../skills";
import { getSearchQueries, parseSalary, shouldStopPaging } from "./html";
import { stripHtml, type FetchPageContext, type JobSource, type NormalizedJob } from "./types";

interface SerpApiGoogleJob {
  job_id?: string;
  title?: string;
  company_name?: string;
  location?: string;
  description?: string;
  via?: string;
  share_link?: string;
  link?: string;
  apply_options?: { link?: string }[];
  extensions?: string[];
  detected_extensions?: { salary?: string };
}

interface SerpApiResponse {
  // SerpApi's Google Jobs engine returns results under `jobs_results`
  // (older/alternate shapes used `jobs` — accept both).
  jobs_results?: SerpApiGoogleJob[];
  jobs?: SerpApiGoogleJob[];
  serpapi_pagination?: { next_page_token?: string };
  error?: string;
}

/**
 * Google Jobs via SerpApi — the reliable way to aggregate the big portals
 * (LinkedIn, Indeed, Glassdoor, ZipRecruiter, ...) from a VPS, because SerpApi
 * fetches them from its own infrastructure instead of getting your IP blocked.
 *
 * Requires a free SerpApi key in SERPAPI_KEY (https://serpapi.com, free tier
 * included). Without it this source fails with a clear message and ingestion
 * simply logs it and moves on.
 *
 * Jobs keep their originating portal in the source name ("google-linkedin",
 * "google-indeed", ...) so dedup keys never collide with the direct adapters
 * and the dashboard shows which portal each posting came from.
 */
export const serpApiGoogleJobsSource: JobSource = {
  id: "google-jobs",
  label: "Google Jobs via SerpApi (LinkedIn/Indeed/Glassdoor)",
  async fetchJobs(location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]> {
    const apiKey = process.env.SERPAPI_KEY;
    if (!apiKey) {
      throw new Error(
        "SERPAPI_KEY is not set — add a free SerpApi key to .env to aggregate LinkedIn/Indeed/Glassdoor via Google Jobs",
      );
    }

    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    const search = async (q: string, loc?: string, nextPageToken?: string): Promise<SerpApiResponse> => {
      const url =
        "https://serpapi.com/search.json?engine=google_jobs" +
        `&q=${encodeURIComponent(q)}&hl=en&api_key=${encodeURIComponent(apiKey)}` +
        (loc ? `&location=${encodeURIComponent(loc)}` : "") +
        (nextPageToken ? `&next_page_token=${encodeURIComponent(nextPageToken)}` : "");
      const response = await fetch(url, { next: { revalidate: 0 } });
      if (!response.ok) throw new Error(`SerpApi responded HTTP ${response.status}`);
      return (await response.json()) as SerpApiResponse;
    };

    // SERPAPI_NUM_PAGES pages per query (each page is one search credit).
    const maxPages = Math.min(Math.max(parseInt(process.env.SERPAPI_NUM_PAGES || "5", 10) || 5, 1), 10);

    for (const query of getSearchQueries()) {
     let nextPageToken: string | undefined;
     for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
      let payload = await search(query, location, nextPageToken);
      // Google Jobs location search is effectively US-centric: non-US places
      // (verified: Berlin in several formats, 2026-12-11) return a
      // "hasn't returned any results" error instead of jobs. Degrade to a
      // global search for that query rather than failing the whole source;
      // the Jobs page location filter still narrows results afterwards.
      if (payload.error?.includes("hasn't returned any results") && location && pageIdx === 0) {
        payload = await search(query, undefined, nextPageToken);
      }
      if (payload.error) throw new Error(`SerpApi error: ${payload.error}`);

      const pageJobs: NormalizedJob[] = [];
      for (const job of payload.jobs_results ?? payload.jobs ?? []) {
        if (!job.job_id || !job.title) continue;
        const via = (job.via ?? "").toLowerCase();
        const source = via.includes("linkedin")
          ? "google-linkedin"
          : via.includes("indeed")
            ? "google-indeed"
            : via.includes("glassdoor")
              ? "google-glassdoor"
              : "google-jobs";
        const dedupKey = `${source}:${job.job_id}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);

        const description = stripHtml(job.description);
        const { salaryMin, salaryMax, currency } = parseSalary(job.detected_extensions?.salary ?? "");
        // Prefer the direct apply/posting link over SerpApi's Google share URL.
        const applyLink = job.apply_options?.[0]?.link || job.share_link || job.link;
        if (!applyLink) continue;

        const tags = [...new Set([...(job.extensions ?? []).map((t) => t.toLowerCase()), ...extractSkills(`${job.title} ${description}`)])];

        const normalized: NormalizedJob = {
          source,
          externalId: job.job_id,
          title: job.title,
          company: job.company_name ?? "Unknown company",
          location: job.location || undefined,
          remote: /remote/i.test(job.location ?? "") || /remote/i.test(job.title),
          description,
          url: applyLink,
          salaryMin,
          salaryMax,
          currency,
          tags,
          postedAt: undefined,
        };
        pageJobs.push(normalized);
      }
      jobs.push(...pageJobs);
      if (await shouldStopPaging(pageJobs, pageContext)) break;
      nextPageToken = payload.serpapi_pagination?.next_page_token;
      if (!nextPageToken) break;
     }
    }

    return jobs;
  },
};
