import { arbeitnowSource } from "./arbeitnow";
import { glassdoorSource } from "./glassdoor";
import { jsearchSource } from "./jsearch";
import { indeedSource } from "./indeed";
import { linkedinSource } from "./linkedin";
import { remoteOkSource } from "./remoteok";
import { serpApiGoogleJobsSource } from "./serpapi";
import type { JobSource } from "./types";

/**
 * All registered ingestion sources. To add a new one (Adzuna, a company's
 * Greenhouse/Lever board, ...), implement JobSource and add it here.
 *
 * Note on the big portals: linkedin/indeed/glassdoor scrape their public
 * pages directly and are frequently bot-blocked (especially from VPS IPs) —
 * failures are logged per-source and don't affect the others. The
 * google-jobs (SerpApi) source is the reliable VPS route to those same
 * portals and needs SERPAPI_KEY in .env.
 */
export const SOURCES: JobSource[] = [
  remoteOkSource,
  arbeitnowSource,
  linkedinSource,
  indeedSource,
  glassdoorSource,
  serpApiGoogleJobsSource,
  jsearchSource,
];

export function getSource(id: string): JobSource | undefined {
  return SOURCES.find((s) => s.id === id);
}

export type { JobSource, NormalizedJob } from "./types";
