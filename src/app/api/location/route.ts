import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * The user's saved location (single-user app: the default SearchProfile's
 * first location). Used as the fallback search location for ingestion
 * when the browser doesn't send one (e.g. VPS cron runs).
 */
async function getDefaultProfile() {
  return prisma.searchProfile.findFirst({ orderBy: { createdAt: "asc" } });
}

export async function GET() {
  const profile = await getDefaultProfile();
  return NextResponse.json({ label: profile?.locations[0] ?? null });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { label?: string };
  const label = body.label?.trim().slice(0, 120);
  if (!label) {
    return NextResponse.json({ error: "label is required" }, { status: 400 });
  }

  const existing = await getDefaultProfile();
  const profile = existing
    ? await prisma.searchProfile.update({ where: { id: existing.id }, data: { locations: [label] } })
    : await prisma.searchProfile.create({ data: { name: "Default", locations: [label] } });

  return NextResponse.json({ label: profile.locations[0] ?? label });
}

export async function DELETE() {
  const existing = await getDefaultProfile();
  if (existing) {
    await prisma.searchProfile.update({ where: { id: existing.id }, data: { locations: [] } });
  }
  return NextResponse.json({ label: null });
}
