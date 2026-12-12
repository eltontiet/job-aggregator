import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * The current user's saved location (their default SearchProfile's first
 * location). Used as the fallback search location for ingestion when the
 * browser doesn't send one.
 */
async function getUserProfile(userId: string) {
  return prisma.searchProfile.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const profile = await getUserProfile(user.id);
  return NextResponse.json({
    label: profile?.locations[0] ?? null,
    lat: profile?.latitude ?? null,
    lon: profile?.longitude ?? null,
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => ({}))) as { label?: string; lat?: number; lon?: number };
  const label = body.label?.trim().slice(0, 120);
  if (!label) {
    return NextResponse.json({ error: "label is required" }, { status: 400 });
  }
  const coordsValid =
    typeof body.lat === "number" && typeof body.lon === "number" &&
    Number.isFinite(body.lat) && Number.isFinite(body.lon) &&
    body.lat >= -90 && body.lat <= 90 && body.lon >= -180 && body.lon <= 180;
  const coordData = coordsValid
    ? { latitude: body.lat as number, longitude: body.lon as number }
    : { latitude: null, longitude: null };

  const existing = await getUserProfile(user.id);
  const profile = existing
    ? await prisma.searchProfile.update({ where: { id: existing.id }, data: { locations: [label], ...coordData } })
    : await prisma.searchProfile.create({ data: { userId: user.id, name: "Default", locations: [label], ...coordData } });

  return NextResponse.json({ label: profile.locations[0] ?? label });
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const existing = await getUserProfile(user.id);
  if (existing) {
    await prisma.searchProfile.update({ where: { id: existing.id }, data: { locations: [] } });
  }
  return NextResponse.json({ label: null });
}
