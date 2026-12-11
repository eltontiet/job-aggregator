import { extractSkills } from "../skills";
import { cleanText, fetchHtml, getSearchQueries, parseSalary, segmentBy } from "./html";
import type { JobSource, NormalizedJob } from "./types";

/**
 * Glassdoor direct adapter (best-effort HTML scraping of the public search page).
 *
 * Reality check: Glassdoor bot-walls most automated traffic — HTTP 403 from
 * many residential IPs and almost all datacenter/VPS IPs (verified 2026-12-11:
 * even the homepage 403s from the dev machine). When that happens fetchHtml
 * throws and ingestion logs it; other sources are unaffected. This parser is
 * for networks/IPs Glassdoor allows. For guaranteed Glassdoor coverage on a
 * VPS, use the SerpApi Google Jobs source (serpapi.ts), which aggregates it.
 */
export const glassdoorSource: JobSource = {
  id: "glassdoor",
  label: "Glassdoor",
  async fetchJobs(location?: string): Promise<NormalizedJob[]> {
    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    for (const query of getSearchQueries()) {
      const url =
        "https://www.glassdoor.com/Job/jobs.htm?suggestCount=0&suggestChosen=false" +
        `&clickSource=searchBtn&typedKeyword=${encodeURIComponent(query)}` +
        (location ? `&locKeyword=${encodeURIComponent(location)}` : "");
      const html = await fetchHtml(url, "Glassdoor");

      for (const segment of segmentBy(html, /href="\/job-listing\//g)) {
        const href = segment.match(/href="(\/job-listing\/[^"]+)"/)?.[1];
        if (!href || seen.has(href)) continue;
        seen.add(href);

        const slug = decodeURIComponent(href.split("?")[0].replace("/job-listing/", ""));
        const titleAttr = segment.match(/title="([^"]+)"/)?.[1];
        const anchorEnd = segment.match(/^href="[^"]+"[^>]*>([\s\S]*?)<\/a>/)?.[1];
        const title = cleanText(titleAttr || anchorEnd) || "Untitled role";
        const company =
          cleanText(segment.match(/class="[^"]*companyName[^"]*"[^>]*>([\s\S]*?)</)?.[1]) ||
          cleanText(segment.match(/data-test="empInc"[^>]*>([\s\S]*?)</)?.[1]) ||
          "Unknown company";
        const location = cleanText(segment.match(/class="[^"]*location[^"]*"[^>]*>([\s\S]*?)</i)?.[1]);
        const { salaryMin, salaryMax, currency } = parseSalary(cleanText(segment.slice(0, 6000)));

        jobs.push({
          source: "glassdoor",
          externalId: slug,
          title,
          company,
          location: location || undefined,
          remote: /remote/i.test(location) || /remote/i.test(title),
          description: "",
          url: `https://www.glassdoor.com${href}`,
          salaryMin,
          salaryMax,
          currency,
          tags: extractSkills(title),
          postedAt: undefined,
        });
      }
    }

    if (jobs.length === 0) {
      throw new Error("Glassdoor returned no job-listing links (bot challenge page or markup changed)");
    }
    return jobs;
  },
};
