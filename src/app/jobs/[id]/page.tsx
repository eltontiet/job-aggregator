import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getActiveResume } from "@/lib/resumes";
import { scoreJobAgainstResume } from "@/lib/matching";
import { MatchBadge } from "@/components/MatchBadge";
import { SaveJobButton } from "@/components/SaveJobButton";
import { TailoredCoverLetter } from "@/components/TailoredCoverLetter";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const job = await prisma.job.findUnique({ where: { id } });
  if (!job) notFound();

  const latestResume = await getActiveResume(user.id);
  const match = scoreJobAgainstResume(job, latestResume);
  const existingApplication = await prisma.application.findFirst({ where: { userId: user.id, jobId: job.id } });
  const userResumes = await prisma.resume.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 });
  const resumeScores = userResumes.map((resume) => ({ resume, match: scoreJobAgainstResume(job, resume) }));
  const bestEntry = [...resumeScores].sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1))[0];
  const canonical = job.duplicateOfId
    ? await prisma.job.findUnique({ where: { id: job.duplicateOfId }, select: { id: true, title: true, company: true, source: true } })
    : null;

  return (
    <div className="space-y-6">
      <Link href="/jobs" className="text-sm font-medium text-stone-900 hover:underline">
        ← Back to jobs
      </Link>

      {canonical && (
        <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          This posting was marked as a <strong>duplicate</strong> of an earlier one from another source:{" "}
          <Link href={`/jobs/${canonical.id}`} className="font-semibold underline">
            {canonical.title} at {canonical.company} (via {canonical.source})
          </Link>
          . Track the canonical posting instead to avoid double-applying.
        </div>
      )}

      <div className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{job.title}</h1>
            <p className="mt-1 text-stone-600">
              {job.company}
              {job.location ? ` · ${job.location}` : ""}
              {job.remote ? " · Remote" : ""}
              {job.type ? ` · ${job.type}` : ""}
              {job.level && job.level !== "unknown" ? ` · ${job.level[0].toUpperCase() + job.level.slice(1)} level` : ""}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              via {job.source}
              {job.postedAt ? ` · posted ${job.postedAt.toLocaleDateString()}` : ""}
              {job.salaryMin || job.salaryMax
                ? ` · ${(job.salaryMin ?? job.salaryMax ?? 0).toLocaleString()}${job.salaryMin && job.salaryMax ? `–${job.salaryMax.toLocaleString()}` : ""} ${job.currency ?? ""}`
                : ""}
            </p>
          </div>
          <MatchBadge score={match?.score} />
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href={job.url}
            target="_blank"
            rel="noreferrer"
            className="rounded bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-800"
          >
            Open original posting ↗
          </a>
          {canonical ? (
            <Link
              href={`/jobs/${canonical.id}`}
              className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700"
            >
              View canonical posting
            </Link>
          ) : existingApplication ? (
            <span className="py-2 text-sm font-medium text-stone-700">
              Already tracked — status: <span className="capitalize">{existingApplication.status}</span> ·{" "}
              <Link href="/applications" className="underline">
                view in Applications
              </Link>
            </span>
          ) : (
            <SaveJobButton jobId={job.id} />
          )}
        </div>

        {job.tags.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-1.5">
            {job.tags.map((tag) => (
              <span key={tag} className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {match && latestResume && (
        <section className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
          <h2 className="text-lg font-semibold">
            Match analysis vs “{latestResume.name}” — {match.score}/100
          </h2>
          <p className="mt-2 text-sm text-stone-600">{match.summary}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-emerald-800">Skills you evidence</h3>
              {match.matchedSkills.length === 0 ? (
                <p className="mt-1 text-sm text-stone-500">None of the listed tags were found in your resume.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {match.matchedSkills.map((s) => (
                    <span key={s} className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-amber-800">Gaps to address</h3>
              {match.missingSkills.length === 0 ? (
                <p className="mt-1 text-sm text-stone-500">No listed gaps. Focus your effort on tailoring experience highlights.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {match.missingSkills.map((s) => (
                    <span key={s} className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <p className="mt-4 text-xs text-stone-500">
            Rule-based v1 scoring (see src/lib/matching.ts). LLM-generated resume tailoring suggestions are on the roadmap.
          </p>
        </section>
      )}

      {userResumes.length > 1 && bestEntry?.match && (
        <section className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
          <h2 className="text-lg font-semibold">Best resume for this job</h2>
          <p className="mt-2 text-sm text-stone-600">
            “{bestEntry.resume.name}” scores{" "}
            <strong>{bestEntry.match.score}%</strong>
            {latestResume && bestEntry.resume.id === latestResume.id ? " (your active resume)" : " (not your active resume)"}.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {resumeScores.map(({ resume, match }) => (
              <span
                key={resume.id}
                className={`rounded px-2 py-0.5 text-xs font-medium ${
                  resume.id === bestEntry.resume.id ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-700"
                }`}
              >
                {resume.name}: {match?.score ?? "—"}%
              </span>
            ))}
          </div>
          {!existingApplication && !canonical && (
            <div className="mt-4">
              <SaveJobButton jobId={job.id} resumeId={bestEntry.resume.id} label={`Save with “${bestEntry.resume.name}”`} />
            </div>
          )}
        </section>
      )}

      <TailoredCoverLetter jobId={job.id} />

      <section className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
        <h2 className="text-lg font-semibold">Job description</h2>
        {job.description ? (
          <div className="mt-3 text-sm leading-relaxed text-stone-700">
            {job.description.split(/\n{2,}/).map((paragraph, i) => (
              <p key={i} className="mb-4 whitespace-pre-wrap last:mb-0">
                {paragraph}
              </p>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-stone-700">No description provided by the source. Open the original posting for details.</p>
        )}
      </section>
    </div>
  );
}
