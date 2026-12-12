import { stripHtml, toDate, type FetchPageContext, type JobSource, type NormalizedJob } from "./types";

interface ArbeitnowJob {
  slug?: string;
  title?: string;
  company_name?: string;
  location?: string;
  remote?: boolean;
  description?: string;
  url?: string;
  tags?: string[];
  job_types?: string[];
  created_at?: string | number; // API returns epoch seconds
}

interface ArbeitnowResponse {
  data?: ArbeitnowJob[];
}

/**
 * Arbeitnow public job-board API (no key required).
 * Docs: https://www.arbeitnow.com/api/job-board-api
 */
export const arbeitnowSource: JobSource = {
  id: "arbeitnow",
  label: "Arbeitnow",
  async fetchJobs(_location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]> {
    const response = await fetch("https://www.arbeitnow.com/api/job-board-api?remote=true", {
      headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
      next: { revalidate: 0 },
    });
    if (!response.ok) throw new Error(`Arbeitnow responded ${response.status}`);

    const payload = (await response.json()) as ArbeitnowResponse;
    // Single page (~300 newest, a few hours of this firehose board) — deeper
    // pagination isn't worthwhile; the fetch window just trims older rows.
    const mapped = (payload.data ?? [])
      .filter((job) => job.slug && job.title && job.url)
      .map((job) => ({
        source: "arbeitnow",
        externalId: job.slug as string,
        title: job.title as string,
        company: job.company_name ?? "Unknown company",
        location: job.location || (job.remote ? "Remote" : undefined),
        remote: Boolean(job.remote),
        type: job.job_types?.[0],
        description: stripHtml(job.description),
        url: job.url as string,
        tags: (job.tags ?? []).map((t) => t.toLowerCase()),
        postedAt: toDate(job.created_at),
      }));
    return pageContext ? mapped.filter((j) => !j.postedAt || j.postedAt >= pageContext.cutoff) : mapped;
  },
};
