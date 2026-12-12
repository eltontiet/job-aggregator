import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { tailorCoverLetter } from "@/lib/coverLetter";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

/**
 * POST /api/cover-letters/tailor { jobId, coverLetterId? }
 * Tailors the user's cover letter (latest by default) to the posting:
 * placeholder substitution + a paragraph naming the skills the posting
 * asks for that the user's latest resume evidences. Returns the tailored
 * text plus matched/missing skills (missing ones are never claimed).
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as { jobId?: string; coverLetterId?: string } | null;
  if (!body?.jobId) {
    return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  }

  const job = await prisma.job.findUnique({ where: { id: body.jobId } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const coverLetter = body.coverLetterId
    ? await prisma.coverLetter.findFirst({ where: { id: body.coverLetterId, userId: user.id } })
    : await prisma.coverLetter.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  if (!coverLetter) {
    return NextResponse.json(
      { error: "No cover letter found — upload or paste one on the Cover Letters page first" },
      { status: 404 },
    );
  }

  const resume = await prisma.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const match = scoreJobAgainstResume(job, resume);

  const tailored = tailorCoverLetter(
    coverLetter.rawText,
    { title: job.title, company: job.company, description: job.description },
    match,
    resume?.skills,
  );

  return NextResponse.json({
    tailoredText: tailored.text,
    matchScore: match?.score ?? null,
    matchedSkills: tailored.matchedSkills,
    missingSkills: tailored.missingSkills,
    replacedPlaceholders: tailored.replacedPlaceholders,
    coverLetter: { id: coverLetter.id, name: coverLetter.name },
    job: { id: job.id, title: job.title, company: job.company },
  });
}
