import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const applications = await prisma.application.findMany({
    where: { userId: user.id },
    include: { job: true, resume: true },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ applications });
}

/** POST /api/applications { jobId, resumeId?, status?, notes? }
 *  If resumeId is omitted, the user's latest resume is used for scoring.
 *  One application per user per job: re-saving returns the existing entry. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body = (await request.json()) as {
    jobId?: string;
    resumeId?: string;
    status?: string;
    notes?: string;
  };
  if (!body.jobId) {
    return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  }

  const existing = await prisma.application.findFirst({ where: { userId: user.id, jobId: body.jobId } });
  if (existing) return NextResponse.json({ application: existing });

  const job = await prisma.job.findUnique({ where: { id: body.jobId } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const resume = body.resumeId
    ? await prisma.resume.findFirst({ where: { id: body.resumeId, userId: user.id } })
    : await prisma.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });

  const match = scoreJobAgainstResume(job, resume);

  const application = await prisma.application.create({
    data: {
      userId: user.id,
      jobId: job.id,
      resumeId: resume?.id,
      status: body.status ?? "saved",
      notes: body.notes,
      matchScore: match?.score,
      matchReport: match ? (match as unknown as Prisma.InputJsonValue) : undefined,
    },
    include: { job: true, resume: true },
  });
  return NextResponse.json({ application }, { status: 201 });
}
