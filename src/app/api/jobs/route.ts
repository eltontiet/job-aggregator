import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

/** GET /api/jobs?q=&location=&level=&source=&remote=true&duplicates=exclude|include|only&limit=50
 *  Duplicates (cross-source copies marked at ingestion) are excluded by default.
 *  Each job includes a match report against the caller's latest resume, if any. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const location = searchParams.get("location")?.trim();
  const level = searchParams.get("level")?.trim();
  const remote = searchParams.get("remote") === "true";
  const source = searchParams.get("source")?.trim();
  const duplicates = searchParams.get("duplicates");
  const limit = Math.min(Number(searchParams.get("limit") ?? 50) || 50, 200);

  const jobs = await prisma.job.findMany({
    where: {
      ...(duplicates === "only"
        ? { duplicateOfId: { not: null } }
        : duplicates === "include"
          ? {}
          : { duplicateOfId: null }),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" as const } },
              { company: { contains: q, mode: "insensitive" as const } },
              { description: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
      ...(location ? { location: { contains: location, mode: "insensitive" as const } } : {}),
      ...(level ? { level } : {}),
      ...(remote ? { remote: true } : {}),
      ...(source ? { source } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  const latestResume = await prisma.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });

  return NextResponse.json({
    jobs: jobs.map((job) => ({
      ...job,
      match: scoreJobAgainstResume(job, latestResume),
    })),
  });
}
