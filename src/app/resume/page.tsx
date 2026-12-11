import Link from "next/link";
import { prisma } from "@/lib/db";
import { ResumeForm } from "@/components/ResumeForm";
import { ResumeUploadForm } from "@/components/ResumeUploadForm";
import { MatchBadge } from "@/components/MatchBadge";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

export default async function ResumePage() {
  const resumes = await prisma.resume.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
  const latest = resumes[0];

  // Show how the latest resume fares against recently indexed jobs,
  // so you can see whether skills are missing from the text.
  const recentJobs = latest ? await prisma.job.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) : [];
  const bestMatches = recentJobs
    .map((job) => ({ job, match: scoreJobAgainstResume(job, latest) }))
    .sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1))
    .slice(0, 5);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Resume</h1>
        <p className="mt-1 text-sm text-stone-600">
          Your latest resume drives match scores everywhere. Upload a PDF/TXT file or paste the text —
          skills are detected automatically either way.
        </p>
      </div>

      <ResumeUploadForm />

      <ResumeForm />

      {resumes.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Saved resumes</h2>
          {resumes.map((resume) => (
            <article key={resume.id} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">
                  {resume.name}
                  {latest && resume.id === latest.id && (
                    <span className="ml-2 rounded bg-stone-900 px-2 py-0.5 text-xs font-medium text-white">latest — used for scoring</span>
                  )}
                </h3>
                <span className="text-xs text-stone-500">saved {resume.createdAt.toLocaleString()}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {resume.skills.length === 0 ? (
                  <span className="text-sm text-stone-500">No known skills detected — make sure the text actually pasted in.</span>
                ) : (
                  resume.skills.map((skill) => (
                    <span key={skill} className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                      {skill}
                    </span>
                  ))
                )}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-stone-700 hover:underline">View raw text</summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-3 font-mono text-xs text-stone-700 ring-1 ring-stone-200">
                  {resume.rawText}
                </pre>
              </details>
            </article>
          ))}
        </section>
      )}

      {latest && bestMatches.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Best matches for “{latest.name}”</h2>
          <div className="space-y-2">
            {bestMatches.map(({ job, match }) => (
              <div key={job.id} className="flex items-center justify-between rounded-lg bg-white px-4 py-3 shadow-sm ring-1 ring-stone-200">
                <div>
                  <Link href={`/jobs/${job.id}`} className="font-medium hover:underline">
                    {job.title}
                  </Link>
                  <span className="text-sm text-stone-600"> · {job.company}</span>
                  {match && match.missingSkills.length > 0 && (
                    <p className="text-xs text-amber-800">Missing: {match.missingSkills.join(", ")}</p>
                  )}
                </div>
                <MatchBadge score={match?.score} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
