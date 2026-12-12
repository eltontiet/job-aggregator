import { extractSkills } from "../skills";
import { cleanText, decodeEntities, fetchHtml, getSearchQueries, textFrom } from "./html";
import { stripHtml, type JobSource, type NormalizedJob } from "./types";

/** Job descriptions live in a schema.org JobPosting JSON-LD block on the
 *  posting page (verified 2026-12-11); fall back to the description markup. */
function extractDescription(page: string): string {
  for (const match of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(match[1]) as { "@type"?: unknown; description?: unknown };
      if (parsed["@type"] === "JobPosting" && typeof parsed.description === "string") {
        // JSON-LD descriptions are HTML with entities still encoded (&lt;p&gt;...).
        return stripHtml(decodeEntities(parsed.description)).slice(0, 6000);
      }
    } catch {
      // Try the next script block / fall through to markup extraction.
    }
  }
  const markers = ["show-more-less-html__markup", "description__text--richtext", "description__text"];
  for (const marker of markers) {
    const idx = page.indexOf(marker);
    if (idx >= 0) return cleanText(page.slice(idx, idx + 20000)).slice(0, 6000);
  }
  return "";
}

/**
 * LinkedIn via its public "jobs-guest" search endpoint — the same unauthenticated
 * search results LinkedIn serves to logged-out visitors.
 * Works from residential IPs; LinkedIn frequently bot-walls datacenter/VPS IPs
 * (fetchHtml then throws and ingestion logs the failure per-source).
 * For guaranteed LinkedIn coverage on a VPS use the SerpApi Google Jobs source.
 */
export const linkedinSource: JobSource = {
  id: "linkedin",
  label: "LinkedIn",
  async fetchJobs(location?: string): Promise<NormalizedJob[]> {
    const jobs: NormalizedJob[] = [];
    const seen = new Set<string>();

    for (const query of getSearchQueries()) {
     for (const start of [0, 25]) {
      const searchUrl =
        "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search" +
        `?keywords=${encodeURIComponent(query)}&start=${start}` +
        (location ? `&location=${encodeURIComponent(location)}` : "");
      const html = await fetchHtml(searchUrl, "LinkedIn");

      // One segment per result card, starting at each card's full-link anchor.
      const cards = html.split(/<a[^>]*class="[^"]*base-card__full-link[^"]*"/);
      for (const card of cards.slice(1)) {
        const href = card.match(/href="([^"]+)"/)?.[1];
        if (!href) continue;
        const url = cleanText(href).split("?")[0];
        const slug = url.split("/jobs/view/")[1];
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);

        const title = textFrom(card, /<h3[^>]*class="[^"]*base-search-card__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/);
        const company = textFrom(card, /<h4[^>]*class="[^"]*base-search-card__subtitle[^"]*"[^>]*>([\s\S]*?)<\/h4>/);
        const location = textFrom(card, /<span[^>]*class="[^"]*job-search-card__location[^"]*"[^>]*>([\s\S]*?)<\/span>/);
        const posted = card.match(/<time[^>]*datetime="([^"]+)"/)?.[1];
        const parsedDate = posted ? new Date(posted) : undefined;

        jobs.push({
          source: "linkedin",
          externalId: slug,
          title: title || "Untitled role",
          company: company || "Unknown company",
          location: location || undefined,
          remote: /remote/i.test(location) || /remote/i.test(title),
          description: "",
          url,
          tags: extractSkills(`${title} ${location}`),
          postedAt: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : undefined,
        });
      }
     }
    }

    if (jobs.length === 0) {
      throw new Error("LinkedIn returned no job cards (markup changed or bot challenge page served)");
    }

    // Best-effort description enrichment from each posting page.
    // Sequential with a pause: parallel bursts get HTTP 429 from LinkedIn.
    // Capped at 25 fetches to bound runtime/rate-limit risk with pagination.
    for (const job of jobs.slice(0, 25)) {
      try {
        const page = await fetchHtml(job.url, "LinkedIn job page");
        job.description = extractDescription(page);
        if (job.description) {
          job.tags = extractSkills(`${job.title} ${job.description}`);
        }
      } catch {
        // Search-card data is enough; leave description empty.
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    return jobs;
  },
};
