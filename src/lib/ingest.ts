import { prisma } from "./db";
import { geocodeLocation } from "./geo";
import { companyKeyOf, findDuplicateOf, titleKeyOf } from "./dedup";
import { detectLevel } from "./level";
import { getSource, SOURCES } from "./sources";
import type { FetchPageContext } from "./sources/types";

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
 *  it falls back to the requesting user's saved location, if any.
 *  New postings that duplicate an earlier cross-source posting are marked
 *  with duplicateOfId instead of competing with the canonical listing. */
export async function runIngestion(sourceId?: string, location?: string, userId?: string): Promise<IngestResult[]> {
  const effectiveLocation =
    location?.trim() ||
    (userId
      ? (await prisma.searchProfile.findFirst({
          where: { userId },
          orderBy: { createdAt: "asc" },
          select: { locations: true },
        }))?.locations[0]
      : undefined) ||
    undefined;

  // Fetch window (default 7 days, JOB_FETCH_WINDOW_DAYS): paginated sources
  // stop once a page is entirely known locally or older than the window.
  const windowDays = Math.min(Math.max(parseInt(process.env.JOB_FETCH_WINDOW_DAYS || "7", 10) || 7, 1), 90);
  const pageContext: FetchPageContext = {
    cutoff: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
    isKnown: async (job) => {
      const byId = await prisma.job.findUnique({
        where: { source_externalId: { source: job.source, externalId: job.externalId } },
        select: { id: true },
      });
      if (byId) return true;
      return (await findDuplicateOf(job)) !== null;
    },
  };

  const sources = sourceId ? SOURCES.filter((s) => s.id === sourceId) : SOURCES;
  if (sourceId && sources.length === 0) {
    return [{ source: sourceId, fetched: 0, created: 0, updated: 0, ok: false, message: "Unknown source" }];
  }

  const results: IngestResult[] = [];

  for (const source of sources) {
    try {
      const jobs = await source.fetchJobs(effectiveLocation, pageContext);
      let created = 0;
      let updated = 0;

      for (const job of jobs) {
        const enriched = {
          ...job,
          level: detectLevel(job.title),
          titleKey: titleKeyOf(job.title),
          companyKey: companyKeyOf(job.company),
        };

        const existing = await prisma.job.findUnique({
          where: { source_externalId: { source: job.source, externalId: job.externalId } },
          select: { id: true },
        });

        let savedId: string;
        if (existing) {
          await prisma.job.update({ where: { id: existing.id }, data: enriched });
          savedId = existing.id;
          updated += 1;
        } else {
          const duplicateOfId = await findDuplicateOf(enriched);
          const createdJob = await prisma.job.create({ data: { ...enriched, duplicateOfId } });
          savedId = createdJob.id;
          created += 1;
        }

        // Fill coordinates for distance filtering when the source didn't
        // provide them (cached by label, so repeats are cheap).
        if (enriched.latitude == null || enriched.longitude == null) {
          const coords = await geocodeLocation(enriched.location ?? "").catch(() => null);
          if (coords) {
            await prisma.job.update({ where: { id: savedId }, data: { latitude: coords.lat, longitude: coords.lon } });
          }
        }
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
