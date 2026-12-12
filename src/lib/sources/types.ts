/** A job posting normalised from any external source into our schema. */
export interface NormalizedJob {
  source: string;
  externalId: string;
  title: string;
  company: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  remote: boolean;
  type?: string;
  description: string;
  url: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  tags: string[];
  postedAt?: Date;
}

/**
 * Paging control supplied by ingestion so adapters can stop early:
 * once a whole page is already known locally, or everything on the page
 * is older than the fetch window, deeper pages only burn API quota.
 */
export interface FetchPageContext {
  /** Jobs posted before this instant are outside the fetch window. */
  cutoff: Date;
  /** True when the posting is already in our DB (this source or a cross-source equivalent). */
  isKnown: (job: NormalizedJob) => Promise<boolean>;
}

export interface JobSource {
  id: string;
  label: string;
  /**
   * Fetch postings, optionally biased to the user's location label
   * (e.g. "Berlin, Germany"). Portal/aggregator sources pass it to their
   * search APIs; global boards (RemoteOK/Arbeitnow) may ignore it.
   * Paginated sources use `pageContext` to stop at known/expired pages.
   */
  fetchJobs(location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]>;
}

/** Strip HTML tags from a source-supplied description. */
export function stripHtml(html: string | undefined | null): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function toDate(value: unknown): Date | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  // Arbeitnow reports epoch *seconds*; treat implausibly small numbers as seconds.
  const ms = typeof value === "number" && value < 1e11 ? value * 1000 : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export { toDate };
