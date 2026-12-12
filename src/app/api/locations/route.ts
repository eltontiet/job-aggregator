import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Location suggestions from postings already in the catalog.
 * GET /api/locations?q=ber -> { locations: ["Berlin, Germany", ...] }
 * Prefix matches first, then substring matches, alphabetical within each.
 * (The client merges these with live place results for new locations.)
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";

  const rows = await prisma.job.findMany({
    distinct: ["location"],
    where: {
      location: {
        not: null,
        ...(q ? { contains: q, mode: "insensitive" as const } : {}),
      },
    },
    select: { location: true },
    take: 300,
  });

  const labels = [...new Set(rows.flatMap((r) => (r.location ? [r.location] : [])))];
  const lowerQ = q.toLowerCase();
  labels.sort((a, b) => {
    const aPrefix = lowerQ && a.toLowerCase().startsWith(lowerQ) ? 0 : 1;
    const bPrefix = lowerQ && b.toLowerCase().startsWith(lowerQ) ? 0 : 1;
    return aPrefix - bPrefix || a.localeCompare(b);
  });

  return NextResponse.json({ locations: labels.slice(0, 20) });
}
