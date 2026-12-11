import { extractSkills } from "../skills";
import { cleanText, fetchHtml, getSearchQueries, parseSalary, segmentBy, textFrom } from "./html";
import type { JobSource, NormalizedJob } from "./types";

/**
 * Indeed direct adapter (best-effort HTML scraping of the public search page).
 *
 * Reality check: Indeed bot-walls most automated traffic — HTTP 403 from many
 * residential IPs and almost all datacenter/VPS IPs (verified 2026-12-11: even
 * the homepage 403s from the dev machine). When that happens fetchHtml throws
 * and ingestion logs it; other sources are unaffected. This parser is for
 * networks/IPs Indeed allows. For guaranteed Indeed coverage on a VPS, use
 * the SerpApi Google Jobs source (serpapi.ts), which aggregates Indeed.
 */
export const indeedSource: JobSource = {
  id: "indeed",
  label: "Indeed",
  async fetchJobs(location?: string): Promise<NormalizedJob[]> {
    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    for (const query of getSearchQueries()) {
      const url = `https://www.indeed.com/jobs?q=${encodeURIComponent(query)}&l=${encodeURIComponent(location ?? "Remote")}&sort=date`;
      const html = await fetchHtml(url, "Indeed");

      for (const segment of segmentBy(html, /data-jk="/g)) {
        const jk = segment.match(/data-jk="([^"]+)"/)?.[1];
        if (!jk || seen.has(jk)) continue;
        seen.add(jk);

        const title =
          textFrom(segment, /<h2[^>]*class="[^"]*jobTitle[^"]*"[^>]*>([\s\S]*?)<\/h2>/) ||
          segment.match(/<span[^>]*title="([^"]+)"/)?.[1] ||
          "";
        const company =
          textFrom(segment, /data-testid="company-name"[^>]*>([\s\S]*?)<\//) ||
          textFrom(segment, /<span[^>]*class="[^"]*companyName[^"]*"[^>]*>([\s\S]*?)<\/span>/);
        const location =
          textFrom(segment, /data-testid="company-location"[^>]*>([\s\S]*?)<\//) ||
          textFrom(segment, /<div[^>]*class="[^"]*companyLocation[^"]*"[^>]*>([\s\S]*?)<\/div>/);
        const description = textFrom(segment, /data-testid="abstract"[^>]*>([\s\S]*?)<\/div>/);
        const salaryText = textFrom(segment, /data-testid="salary-snippet-container"[^>]*>([\s\S]*?)<\/div>/);
        const { salaryMin, salaryMax, currency } = parseSalary(salaryText);

        jobs.push({
          source: "indeed",
          externalId: jk,
          title: cleanText(title) || "Untitled role",
          company: company || "Unknown company",
          location: location || undefined,
          remote: /remote/i.test(location) || /remote/i.test(title),
          description,
          url: `https://www.indeed.com/viewjob?jk=${jk}`,
          salaryMin,
          salaryMax,
          currency,
          tags: extractSkills(`${title} ${description}`),
          postedAt: undefined,
        });
      }
    }

    if (jobs.length === 0) {
      throw new Error("Indeed returned no job cards (bot challenge page or markup changed)");
    }
    return jobs;
  },
};

