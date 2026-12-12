import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ResumeForm } from "@/components/ResumeForm";
import { ResumeUploadForm } from "@/components/ResumeUploadForm";
import { MatchBadge } from "@/components/MatchBadge";
import { scoreJobAgainstResume } from "@/lib/matching";
import { analyzeResume, type ResumeSuggestion } from "@/lib/resumeAdvice";

export const dynamic = "force-dynamic";

const SEVERITY_STYLES: Record<ResumeSuggestion["severity"], string> = {
  high: "bg-red-100 text-red-800 ring-red-600/20",
  medium: "bg-amber-100 text-amber-800 ring-amber-600/20",
  low: "bg-stone-200 text-stone-700 ring-stone-600/20",
};

export default async function ResumePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const resumes = await prisma.resume.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 });
  const latest = resumes[0];

  // Show how the latest resume fares against recently indexed jobs, and
  // derive improvement suggestions from gaps across the best-matching ones.
  const recentJobs = latest
    ? await prisma.job.findMany({ where: { duplicateOfId: null }, orderBy: { createdAt: "desc" }, take: 100 })
    : [];
  const scored = recentJobs.map((job) => ({
    title: job.title,
    company: job.company,
    match: scoreJobAgainstResume(job, latest),
    job,
  }));
  const bestMatches = [...scored].sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1)).slice(0, 5);
  const suggestions = latest ? analyzeResume(latest, scored) : [];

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

      {latest && suggestions.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">Improvement suggestions for “{latest.name}”</h2>
          <p className="mt-1 text-sm text-stone-600">
            Rule-based checks (contact info, quantification, wording, structure) plus skills your best-matching
            postings ask for that aren&apos;t evidenced yet. Prioritised high → low.
          </p>
          <div className="mt-3 space-y-3">
            {suggestions.map((s, i) => (
              <article key={i} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${SEVERITY_STYLES[s.severity]}`}>
                    {s.severity}
                  </span>
                  <span className="text-xs font-medium tracking-wide text-stone-500 uppercase">{s.category}</span>
                  <h3 className="font-medium">{s.title}</h3>
                </div>
                <p className="mt-2 text-sm text-stone-600">{s.detail}</p>
              </article>
            ))}
          </div>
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
