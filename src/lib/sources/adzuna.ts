import { extractSkills } from "../skills";
import { getSearchQueries } from "./html";
import { stripHtml, toDate, type JobSource, type NormalizedJob } from "./types";

interface AdzunaJob {
  id?: string | number;
  title?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  description?: string;
  salary_min?: number;
  salary_max?: number;
  redirect_url?: string;
  created?: string;
  category?: { label?: string; tag?: string };
  contract_type?: string;
  contract_time?: string;
}

interface AdzunaResponse {
  results?: AdzunaJob[];
  count?: number;
}

const CURRENCY_BY_COUNTRY: Record<string, string> = {
  ca: "CAD",
  us: "USD",
  gb: "GBP",
  de: "EUR",
  fr: "EUR",
  at: "EUR",
  au: "AUD",
  nz: "NZD",
  in: "INR",
  pl: "PLN",
  br: "BRL",
  za: "ZAR",
};

/**
 * Adzuna job search API (https://developer.adzuna.com) — official REST API
 * with a dedicated Canada endpoint (`/jobs/ca/search/...`, CAD salaries).
 * Self-serve and free: register at developer.adzuna.com to get an
 * app_id + app_key, then set ADZUNA_APP_ID / ADZUNA_APP_KEY in .env.
 * Optional ADZUNA_COUNTRY overrides the market (default "ca").
 *
 * Unlike the scraped portals this is a real API, so it should work reliably
 * from the VPS. Caveat: the free API returns a description *snippet*, not
 * the full posting — enough for skill matching, with a link out for detail.
 * The `where` parameter takes the user's saved location label verbatim.
 */
export const adzunaSource: JobSource = {
  id: "adzuna",
  label: "Adzuna",
  async fetchJobs(location?: string): Promise<NormalizedJob[]> {
    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;
    if (!appId || !appKey) {
      throw new Error(
        "ADZUNA_APP_ID/ADZUNA_APP_KEY are not set — register free at developer.adzuna.com and add them to .env",
      );
    }

    const country = (process.env.ADZUNA_COUNTRY || "ca").toLowerCase();
    const source = `adzuna-${country}`;
    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    for (const query of getSearchQueries()) {
      const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        results_per_page: "50",
        what: query,
        "content-type": "application/json",
      });
      if (location) params.set("where", location);

      const url = `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1?${params}`;
      const response = await fetch(url, {
        headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
        next: { revalidate: 0 },
      });
      if (!response.ok) throw new Error(`Adzuna responded HTTP ${response.status}`);

      const payload = (await response.json()) as AdzunaResponse;

      for (const job of payload.results ?? []) {
        if (job.id === undefined || !job.title || !job.redirect_url) continue;
        const externalId = String(job.id);
        if (seen.has(externalId)) continue;
        seen.add(externalId);

        const description = stripHtml(job.description);
        const locationLabel = job.location?.display_name || undefined;
        const tags = [
          ...new Set([
            ...(job.category?.tag ? [job.category.tag] : []),
            ...extractSkills(`${job.title} ${description}`),
          ]),
        ];

        jobs.push({
          source,
          externalId,
          title: job.title,
          company: job.company?.display_name ?? "Unknown company",
          location: locationLabel,
          remote: /remote/i.test(job.title) || /remote/i.test(locationLabel ?? ""),
          type: job.contract_type || job.contract_time || undefined,
          description,
          url: job.redirect_url,
          salaryMin: job.salary_min ? Math.round(job.salary_min) : undefined,
          salaryMax: job.salary_max ? Math.round(job.salary_max) : undefined,
          currency: CURRENCY_BY_COUNTRY[country],
          tags,
          postedAt: toDate(job.created),
        });
      }
    }

    return jobs;
  },
};
