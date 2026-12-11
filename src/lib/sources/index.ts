import { arbeitnowSource } from "./arbeitnow";
import { remoteOkSource } from "./remoteok";
import type { JobSource } from "./types";

/**
 * All registered ingestion sources. To add a new one (Adzuna, a company's
 * Greenhouse/Lever board, ...), implement JobSource and add it here.
 */
export const SOURCES: JobSource[] = [remoteOkSource, arbeitnowSource];

export function getSource(id: string): JobSource | undefined {
  return SOURCES.find((s) => s.id === id);
}

export type { JobSource, NormalizedJob } from "./types";
