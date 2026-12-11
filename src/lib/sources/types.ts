/** A job posting normalised from any external source into our schema. */
export interface NormalizedJob {
  source: string;
  externalId: string;
  title: string;
  company: string;
  location?: string;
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

export interface JobSource {
  id: string;
  label: string;
  /**
   * Fetch postings, optionally biased to the user's location label
   * (e.g. "Berlin, Germany"). Portal/aggregator sources pass it to their
   * search APIs; global boards (RemoteOK/Arbeitnow) may ignore it.
   */
  fetchJobs(location?: string): Promise<NormalizedJob[]>;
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
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export { toDate };
