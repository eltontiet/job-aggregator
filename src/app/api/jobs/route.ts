import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { distanceForJob, ensureJobCoords, resolveUserCenter } from "@/lib/geo";
import { getActiveResume } from "@/lib/resumes";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

/** GET /api/jobs?q=&location=&level=&source=&remote=true&duplicates=exclude|include|only&sort=date|location|match|distance&within=<km>&limit=100
 *  `within` (km from your saved location) and `sort=distance` resolve your
 *  centre from your saved profile (geocoding the label if needed); remote
 *  jobs without a locatable place are included at any distance.
 *  Duplicates (cross-source copies marked at ingestion) are excluded by default.
 *  Each job includes a match report against the caller's latest resume, if any. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const location = searchParams.get("location")?.trim();
  const level = searchParams.get("level")?.trim();
  const remote = searchParams.get("remote") === "true";
  const source = searchParams.get("source")?.trim();
  const duplicates = searchParams.get("duplicates");
  const sort = searchParams.get("sort");
  const withinRaw = Number(searchParams.get("within"));
  const withinKm = Number.isFinite(withinRaw) && withinRaw > 0 ? Math.min(withinRaw, 10000) : undefined;
  const distanceActive = withinKm !== undefined || sort === "distance";
  const limit = Math.min(Number(searchParams.get("limit") ?? 100) || 100, 500);

  const jobs = await prisma.job.findMany({
    where: {
      ...(duplicates === "only"
        ? { duplicateOfId: { not: null } }
        : duplicates === "include"
          ? {}
          : { duplicateOfId: null }),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" as const } },
              { company: { contains: q, mode: "insensitive" as const } },
              { description: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
      ...(location ? { location: { contains: location, mode: "insensitive" as const } } : {}),
      ...(level ? { level } : {}),
      ...(remote ? { remote: true } : {}),
      ...(source ? { source } : {}),
    },
    orderBy: sort === "location" ? [{ location: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] : { createdAt: "desc" },
    // Pool larger than `limit` when distance filtering may drop rows.
    take: distanceActive ? 500 : limit,
  });

  const latestResume = await getActiveResume(user.id);

  const center = distanceActive ? await resolveUserCenter(user.id) : null;
  let pool = jobs;
  if (center) {
    await ensureJobCoords(jobs);
    let withDistance = jobs.map((job) => ({ ...job, distanceKm: distanceForJob(center, job) }));
    if (withinKm !== undefined) {
      withDistance = withDistance.filter((job) => (job.distanceKm === null ? job.remote : job.distanceKm <= withinKm));
    }
    if (sort === "distance") {
      withDistance.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    }
    pool = withDistance.slice(0, limit) as typeof jobs;
  }

  const withMatch = pool.map((job) => ({
    ...job,
    distanceKm: "distanceKm" in job ? (job as { distanceKm?: number | null }).distanceKm ?? null : null,
    match: scoreJobAgainstResume(job, latestResume),
  }));
  if (sort === "match") {
    withMatch.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));
  }

  return NextResponse.json({
    jobs: withMatch,
    distanceCenter: center ? { label: center.label, lat: center.lat, lon: center.lon } : null,
  });
}
