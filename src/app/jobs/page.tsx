import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { distanceForJob, ensureJobCoords, resolveUserCenter } from "@/lib/geo";
import { getActiveResume } from "@/lib/resumes";
import { LEVEL_FILTERS } from "@/lib/level";
import { scoreJobAgainstResume } from "@/lib/matching";
import { JobCard } from "@/components/JobCard";
import { LocationInput } from "@/components/LocationInput";
import { IngestButton } from "@/components/IngestButton";

export const dynamic = "force-dynamic";

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; location?: string; source?: string; level?: string; duplicates?: string; remote?: string; sort?: string; within?: string }>;
}) {
  const { q, location, source, level, duplicates, remote, sort, within } = await searchParams;

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [sourceRows] = await Promise.all([prisma.job.groupBy({ by: ["source"] })]);
  const sources = sourceRows.map((r) => r.source).sort();

  const jobs = await prisma.job.findMany({
    where: {
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" as const } },
              { company: { contains: q, mode: "insensitive" as const } },
              { description: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
      ...(duplicates === "only"
        ? { duplicateOfId: { not: null } }
        : duplicates === "include"
          ? {}
          : { duplicateOfId: null }),
      ...(location ? { location: { contains: location, mode: "insensitive" as const } } : {}),
      ...(level ? { level } : {}),
      ...(source ? { source } : {}),
      ...(remote === "on" ? { remote: true } : {}),
    },
    orderBy: sort === "location" ? [{ location: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] : { createdAt: "desc" },
    take: 500,
  });

  const latestResume = await getActiveResume(user.id);

  const withinRaw = Number(within);
  const withinKm = Number.isFinite(withinRaw) && withinRaw > 0 ? Math.min(withinRaw, 10000) : undefined;
  const distanceActive = withinKm !== undefined || sort === "distance";
  const distanceCenter = distanceActive ? await resolveUserCenter(user.id) : null;

  let displayJobs: ((typeof jobs)[number] & { distanceKm?: number | null })[] = jobs;
  if (distanceCenter) {
    await ensureJobCoords(jobs);
    let withDistance = jobs.map((job) => ({ ...job, distanceKm: distanceForJob(distanceCenter, job) }));
    if (withinKm !== undefined) {
      withDistance = withDistance.filter((job) => (job.distanceKm === null ? job.remote : job.distanceKm <= withinKm));
    }
    if (sort === "distance") {
      withDistance.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    }
    displayJobs = withDistance;
  }

  const scored = displayJobs.map((job) => ({ job, match: scoreJobAgainstResume(job, latestResume) }));
  if (sort === "match") {
    scored.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Jobs</h1>
          <p className="mt-1 text-sm text-stone-600">
            {scored.length} result{scored.length === 1 ? "" : "s"}
            {latestResume ? ` · scored against “${latestResume.name}”` : " · add a resume to see match scores"}
          </p>
        </div>
        <IngestButton />
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
        <label className="text-sm font-medium text-stone-700">
          Search
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder="title, company, keyword…"
            className="mt-1 block w-64 rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          />
        </label>
        <label className="text-sm font-medium text-stone-700">
          Location
          <span className="mt-1 block w-52">
            <LocationInput name="location" defaultValue={location ?? ""} placeholder="city, country, Remote…" />
          </span>
        </label>
        <label className="text-sm font-medium text-stone-700">
          Source
          <select
            name="source"
            defaultValue={source ?? ""}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-stone-700">
          <input type="checkbox" name="remote" defaultChecked={remote === "on"} className="h-4 w-4" />
          Remote only
        </label>
        <label className="text-sm font-medium text-stone-700">
          Level
          <select
            name="level"
            defaultValue={level ?? ""}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="">Any level</option>
            {LEVEL_FILTERS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-stone-700">
          Duplicates
          <select
            name="duplicates"
            defaultValue={duplicates ?? ""}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="">Hide duplicates</option>
            <option value="include">Show duplicates too</option>
            <option value="only">Duplicates only</option>
          </select>
        </label>
        <label className="text-sm font-medium text-stone-700">
          Distance
          <select
            name="within"
            defaultValue={within ?? ""}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="">Any distance</option>
            <option value="20">Within 20 km</option>
            <option value="50">Within 50 km</option>
            <option value="100">Within 100 km</option>
            <option value="250">Within 250 km</option>
          </select>
        </label>
        <label className="text-sm font-medium text-stone-700">
          Sort
          <select
            name="sort"
            defaultValue={sort ?? "newest"}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="newest">Newest first</option>
            <option value="match">Best match</option>
            <option value="location">Location (A–Z)</option>
            <option value="distance">Distance (nearest)</option>
          </select>
        </label>
        <button type="submit" className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700">
          Apply filters
        </button>
      </form>

      {distanceActive && (
        <p className="text-sm text-stone-600">
          {distanceCenter ? (
            <>
              Distances from <strong>{distanceCenter.label}</strong> · remote jobs included at any distance.
            </>
          ) : (
            "Set your location on the Dashboard to use distance filters."
          )}
        </p>
      )}

      {scored.length === 0 ? (
        <div className="rounded-lg bg-white p-6 text-sm text-stone-600 shadow-sm ring-1 ring-stone-200">
          No jobs match. Try clearing the filters, or fetch the latest postings.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {scored.map(({ job, match }) => (
            <JobCard key={job.id} job={job} matchScore={match?.score} />
          ))}
        </div>
      )}
    </div>
  );
}
