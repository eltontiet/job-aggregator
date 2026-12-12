import { stripHtml, toDate, type FetchPageContext, type JobSource, type NormalizedJob } from "./types";

interface RemoteOkJob {
  id?: string | number;
  position?: string;
  company?: string;
  location?: string;
  description?: string;
  url?: string;
  tags?: string[];
  salary_min?: number;
  salary_max?: number;
  date?: string;
  logo?: string;
}

/**
 * RemoteOK public API: https://remoteok.com/api
 * No API key required. The first array element is a legal notice, not a job.
 */
export const remoteOkSource: JobSource = {
  id: "remoteok",
  label: "RemoteOK",
  async fetchJobs(_location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]> {
    const response = await fetch("https://remoteok.com/api", {
      headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
      next: { revalidate: 0 },
    });
    if (!response.ok) throw new Error(`RemoteOK responded ${response.status}`);

    const data = (await response.json()) as RemoteOkJob[];
    // Single latest-100 response (no pagination); window filter trims older rows.
    const mapped = data
      .filter((job) => job.id !== undefined && job.position)
      .map((job) => ({
        source: "remoteok",
        externalId: String(job.id),
        title: job.position ?? "Untitled role",
        company: job.company ?? "Unknown company",
        location: job.location || "Remote",
        remote: true,
        type: "full-time",
        description: stripHtml(job.description),
        url: job.url ?? `https://remoteok.com/remote-jobs/${job.id}`,
        salaryMin: job.salary_min || undefined,
        salaryMax: job.salary_max || undefined,
        currency: job.salary_min ? "USD" : undefined,
        tags: (job.tags ?? []).map((t) => t.toLowerCase()),
        postedAt: toDate(job.date),
      }));
    return pageContext ? mapped.filter((j) => !j.postedAt || j.postedAt >= pageContext.cutoff) : mapped;
  },
};
