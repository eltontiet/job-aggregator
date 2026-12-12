import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MatchBadge } from "@/components/MatchBadge";
import { StatusSelect } from "@/components/StatusSelect";

export const dynamic = "force-dynamic";

const COLUMNS = ["saved", "applied", "interviewing", "offer", "rejected"] as const;

export default async function ApplicationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const applications = await prisma.application.findMany({
    where: { userId: user.id },
    include: { job: true },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Applications</h1>
        <p className="mt-1 text-sm text-stone-600">
          {applications.length} tracked · move jobs through the pipeline as you hear back.
        </p>
      </div>

      {applications.length === 0 ? (
        <div className="rounded-lg bg-white p-6 text-sm text-stone-600 shadow-sm ring-1 ring-stone-200">
          Nothing tracked yet. Open a job in{" "}
          <Link href="/jobs" className="font-semibold text-stone-900 underline">
            Jobs
          </Link>{" "}
          and click “Save &amp; track this job”.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          {COLUMNS.map((status) => {
            const items = applications.filter((a) => a.status === status);
            return (
              <section key={status} className="rounded-lg bg-stone-200/70 p-3 ring-1 ring-stone-300/60">
                <h2 className="mb-3 text-sm font-semibold capitalize">
                  {status} <span className="text-stone-500">({items.length})</span>
                </h2>
                <div className="space-y-3">
                  {items.map((app) => (
                    <article key={app.id} className="rounded bg-white p-3 shadow-sm ring-1 ring-stone-200">
                      <Link href={`/jobs/${app.job.id}`} className="text-sm font-semibold hover:underline">
                        {app.job.title}
                      </Link>
                      <p className="text-xs text-stone-600">
                        {app.job.company}
                        {app.job.location ? ` · ${app.job.location}` : ""}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <MatchBadge score={app.matchScore} />
                        <a href={app.job.url} target="_blank" rel="noreferrer" className="text-xs font-medium text-stone-900 hover:underline">
                          Posting ↗
                        </a>
                      </div>
                      <div className="mt-3">
                        <StatusSelect applicationId={app.id} status={app.status} />
                      </div>
                    </article>
                  ))}
                  {items.length === 0 && <p className="text-xs text-stone-500">No jobs here.</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
