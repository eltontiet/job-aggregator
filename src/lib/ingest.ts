import { prisma } from "./db";
import { getSource, SOURCES } from "./sources";

export interface IngestResult {
  source: string;
  fetched: number;
  created: number;
  updated: number;
  ok: boolean;
  message?: string;
  location?: string;
}

/** Fetch jobs from one source (or all sources) and upsert them, de-duplicated
 *  on (source, externalId). Every run is logged to IngestionRun.
 *  `location` (e.g. "Berlin, Germany") biases portal searches; when omitted
 *  it falls back to the saved default SearchProfile location, if any. */
export async function runIngestion(sourceId?: string, location?: string): Promise<IngestResult[]> {
  const effectiveLocation =
    location?.trim() ||
    (await prisma.searchProfile.findFirst({ orderBy: { createdAt: "asc" }, select: { locations: true } }))?.locations[0] ||
    undefined;
  const sources = sourceId ? SOURCES.filter((s) => s.id === sourceId) : SOURCES;
  if (sourceId && sources.length === 0) {
    return [{ source: sourceId, fetched: 0, created: 0, updated: 0, ok: false, message: "Unknown source" }];
  }

  const results: IngestResult[] = [];

  for (const source of sources) {
    try {
      const jobs = await source.fetchJobs(effectiveLocation);
      let created = 0;
      let updated = 0;

      for (const job of jobs) {
        const existing = await prisma.job.findUnique({
          where: { source_externalId: { source: job.source, externalId: job.externalId } },
          select: { id: true },
        });
        await prisma.job.upsert({
          where: { source_externalId: { source: job.source, externalId: job.externalId } },
          update: { ...job },
          create: { ...job },
        });
        if (existing) updated += 1;
        else created += 1;
      }

      await prisma.ingestionRun.create({
        data: { source: source.id, fetched: jobs.length, created, ok: true },
      });
      results.push({ source: source.id, fetched: jobs.length, created, updated, ok: true, location: effectiveLocation });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await prisma.ingestionRun.create({
        data: { source: source.id, fetched: 0, created: 0, ok: false, message },
      });
      results.push({ source: source.id, fetched: 0, created: 0, updated: 0, ok: false, message, location: effectiveLocation });
    }
  }

  return results;
}

export { getSource };
