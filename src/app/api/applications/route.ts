import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

export async function GET() {
  const applications = await prisma.application.findMany({
    include: { job: true, resume: true },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ applications });
}

/** POST /api/applications { jobId, resumeId?, status?, notes? }
 *  If resumeId is omitted, the latest resume is used for scoring.
 *  One application per job: re-saving returns the existing entry. */
export async function POST(request: Request) {
  const body = (await request.json()) as {
    jobId?: string;
    resumeId?: string;
    status?: string;
    notes?: string;
  };
  if (!body.jobId) {
    return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  }

  const existing = await prisma.application.findFirst({ where: { jobId: body.jobId } });
  if (existing) return NextResponse.json({ application: existing });

  const job = await prisma.job.findUnique({ where: { id: body.jobId } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const resume = body.resumeId
    ? await prisma.resume.findUnique({ where: { id: body.resumeId } })
    : await prisma.resume.findFirst({ orderBy: { createdAt: "desc" } });

  const match = scoreJobAgainstResume(job, resume);

  const application = await prisma.application.create({
    data: {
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
