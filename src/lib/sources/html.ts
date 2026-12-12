import { stripHtml, type FetchPageContext, type NormalizedJob } from "./types";

/**
 * Decide whether a paginated source should stop after this page:
 * stop when the page is empty, every job is already known locally, or
 * every dated job is older than the fetch window. Without a context
 * (legacy direct calls) stop after the first page.
 */
export async function shouldStopPaging(
  pageJobs: NormalizedJob[],
  pageContext?: FetchPageContext,
): Promise<boolean> {
  if (pageJobs.length === 0) return true;
  if (!pageContext) return true;
  const known = await Promise.all(pageJobs.map((job) => pageContext.isKnown(job).catch(() => false)));
  if (known.every(Boolean)) return true;
  const dated = pageJobs.filter((job) => job.postedAt);
  return dated.length > 0 && dated.every((job) => job.postedAt! < pageContext.cutoff);
}

/**
 * Helpers shared by the HTML-scraping portal adapters
 * (LinkedIn / Indeed / Glassdoor). These portals bot-block aggressively,
 * especially from datacenter IPs: when they do, fetchHtml fails with a
 * clear message and ingestion logs it per-source instead of breaking.
 * For reliable VPS coverage of these portals, use the SerpApi
 * Google Jobs adapter (serpapi.ts), which aggregates them legitimately.
 */

export const PORTAL_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

export async function fetchHtml(url: string, label: string): Promise<string> {
  const response = await fetch(url, { headers: PORTAL_HEADERS, next: { revalidate: 0 } });
  if (!response.ok) {
    throw new Error(
      `${label} responded HTTP ${response.status} — likely bot-blocked from this IP ` +
        `(common on VPS/datacenter IPs). The SerpApi Google Jobs source is the reliable route for this portal.`,
    );
  }
  return response.text();
}

/** Search terms used by portal/aggregator sources. Override with JOB_SEARCH_KEYWORDS="a,b,c". */
export function getSearchQueries(): string[] {
  const fromEnv = (process.env.JOB_SEARCH_KEYWORDS ?? "")
    .split(",")
    .map((q) => q.trim())
    .filter(Boolean);
  return fromEnv.length > 0 ? fromEnv : ["software engineer", "developer"];
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Strip tags + decode entities + collapse whitespace. */
export function cleanText(fragment: string | undefined | null): string {
  if (!fragment) return "";
  return decodeEntities(stripHtml(fragment)).trim();
}

/** First capture of `pattern` cleaned as text, or "" if no match. */
export function textFrom(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  return match ? cleanText(match[1]) : "";
}

/** Split HTML into segments starting at each match of `marker`. */
export function segmentBy(html: string, marker: RegExp): string[] {
  const starts: number[] = [];
  for (const match of html.matchAll(marker)) {
    if (match.index !== undefined) starts.push(match.index);
  }
  return starts.map((start, i) => html.slice(start, starts[i + 1] ?? undefined));
}

/** Best-effort salary range extraction, e.g. "$80,000 - $100,000 a year". */
export function parseSalary(
  text: string,
): { salaryMin?: number; salaryMax?: number; currency?: string } {
  const currency = text.includes("$")
    ? "USD"
    : text.includes("€")
      ? "EUR"
      : text.includes("£")
        ? "GBP"
        : undefined;
  const numbers = (text.match(/\d{1,3}(?:,\d{3})+|\d+/g) ?? []).map((n) => parseInt(n.replace(/,/g, ""), 10));
  const plausible = numbers.filter((n) => n >= 10);
  if (plausible.length === 0) return { currency };
  const hourly = /hour|per hour|\/hr/i.test(text);
  const scale = (n: number) => (hourly && n < 1000 ? n * 2080 : n);
  return {
    salaryMin: scale(plausible[0]),
    salaryMax: plausible[1] !== undefined ? scale(plausible[1]) : undefined,
    currency,
  };
}
