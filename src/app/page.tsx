import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";
import { JobCard } from "@/components/JobCard";
import { IngestButton } from "@/components/IngestButton";
import { LocationCard } from "@/components/LocationCard";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [jobCount, duplicateCount, applicationCount, sources, latestResume, lastRun, recentJobs] = await Promise.all([
    prisma.job.count({ where: { duplicateOfId: null } }),
    prisma.job.count({ where: { duplicateOfId: { not: null } } }),
    prisma.application.count({ where: { userId: user.id } }),
    prisma.job.groupBy({ by: ["source"], _count: true }),
    prisma.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    prisma.ingestionRun.findFirst({ orderBy: { createdAt: "desc" } }),
    prisma.job.findMany({ where: { duplicateOfId: null }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);

  const scored = recentJobs
    .map((job) => ({ job, match: scoreJobAgainstResume(job, latestResume) }))
    .sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1));
  const topMatches = latestResume ? scored.slice(0, 5) : [];
  const latest = recentJobs.slice(0, 5);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-stone-600">
            {jobCount} jobs indexed · {applicationCount} tracked applications
            {sources.length > 0 && <> · sources: {sources.map((s) => `${s.source} (${s._count})`).join(", ")}</>}
            {duplicateCount > 0 && (
              <>
                {" "}· {duplicateCount} cross-source duplicates hidden (
                <Link href="/jobs?duplicates=only" className="font-medium underline">
                  review them
                </Link>
                )
              </>
            )}
          </p>
          {lastRun && (
            <p className="mt-1 text-xs text-stone-500">
              Last fetch: {lastRun.source} — {lastRun.ok ? `${lastRun.fetched} fetched, ${lastRun.created} new` : `failed (${lastRun.message})`} ·{" "}
              {lastRun.createdAt.toLocaleString()}
            </p>
          )}
        </div>
        <IngestButton />
      </div>

      <LocationCard />

      {!latestResume && (
        <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          No resume yet — match scores and recommendations need one.{" "}
          <Link href="/resume" className="font-semibold underline">
            Add your resume →
          </Link>
        </div>
      )}

      {jobCount === 0 && (
        <div className="rounded-lg bg-white p-6 text-sm text-stone-600 shadow-sm ring-1 ring-stone-200">
          No jobs yet. Click <strong>Fetch latest jobs</strong> above to pull postings from RemoteOK and Arbeitnow,
          or run the seed script (<code>docker compose run --rm app node prisma/seed.mjs</code>) for sample data.
        </div>
      )}

      {topMatches.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Top matches for your resume</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {topMatches.map(({ job, match }) => (
              <JobCard key={job.id} job={job} matchScore={match?.score} />
            ))}
          </div>
        </section>
      )}

      {latest.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Latest postings</h2>
            <Link href="/jobs" className="text-sm font-medium text-stone-900 hover:underline">
              Browse all jobs →
            </Link>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {latest.map((job) => (
              <JobCard key={job.id} job={job} matchScore={scoreJobAgainstResume(job, latestResume)?.score} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
