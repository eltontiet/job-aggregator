import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { scoreJobAgainstResume } from "@/lib/matching";

export const dynamic = "force-dynamic";

/** GET /api/jobs?q=&location=&remote=true&source=&limit=50
 *  Each job includes a match report against your latest resume, if one exists. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const location = searchParams.get("location")?.trim();
  const remote = searchParams.get("remote") === "true";
  const source = searchParams.get("source")?.trim();
  const limit = Math.min(Number(searchParams.get("limit") ?? 50) || 50, 200);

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
      ...(location ? { location: { contains: location, mode: "insensitive" as const } } : {}),
      ...(remote ? { remote: true } : {}),
      ...(source ? { source } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  const latestResume = await prisma.resume.findFirst({ orderBy: { createdAt: "desc" } });

  return NextResponse.json({
    jobs: jobs.map((job) => ({
      ...job,
      match: scoreJobAgainstResume(job, latestResume),
    })),
  });
}
