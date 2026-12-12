import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEVEL_FILTERS } from "@/lib/level";
import { scoreJobAgainstResume } from "@/lib/matching";
import { JobCard } from "@/components/JobCard";
import { IngestButton } from "@/components/IngestButton";

export const dynamic = "force-dynamic";

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; location?: string; source?: string; level?: string; duplicates?: string; remote?: string; sort?: string }>;
}) {
  const { q, location, source, level, duplicates, remote, sort } = await searchParams;

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [locationRows, sourceRows] = await Promise.all([
    prisma.job.findMany({
      distinct: ["location"],
      where: { location: { not: null } },
      select: { location: true },
      take: 500,
    }),
    prisma.job.groupBy({ by: ["source"] }),
  ]);
  const locations = [...new Set(locationRows.flatMap((r) => (r.location ? [r.location] : [])))].sort().slice(0, 60);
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
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const latestResume = await prisma.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });

  const scored = jobs.map((job) => ({ job, match: scoreJobAgainstResume(job, latestResume) }));
  if (sort === "match") {
    scored.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Jobs</h1>
          <p className="mt-1 text-sm text-stone-600">
            {jobs.length} result{jobs.length === 1 ? "" : "s"}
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
          <input
            name="location"
            defaultValue={location ?? ""}
            placeholder="city, country, Remote…"
            list="location-options"
            className="mt-1 block w-52 rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          />
          <datalist id="location-options">
            {locations.map((loc) => (
              <option key={loc} value={loc} />
            ))}
          </datalist>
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
          Sort
          <select
            name="sort"
            defaultValue={sort ?? "newest"}
            className="mt-1 block rounded border border-stone-300 bg-white px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          >
            <option value="newest">Newest first</option>
            <option value="match">Best match</option>
          </select>
        </label>
        <button type="submit" className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700">
          Apply filters
        </button>
      </form>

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
