import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** PATCH /api/resumes/:id { isDefault: true } — make this the active resume. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { isDefault?: boolean };
  if (body.isDefault !== true) {
    return NextResponse.json({ error: "Only { isDefault: true } is supported" }, { status: 400 });
  }

  const owned = await prisma.resume.findFirst({ where: { id, userId: user.id } });
  if (!owned) return NextResponse.json({ error: "Resume not found" }, { status: 404 });

  const resume = await prisma.$transaction(async (tx) => {
    await tx.resume.updateMany({ where: { userId: user.id, isDefault: true }, data: { isDefault: false } });
    return tx.resume.update({ where: { id }, data: { isDefault: true } });
  });

  return NextResponse.json({ resume });
}

/** DELETE /api/resumes/:id — owner only. If it was active, the latest
 *  remaining resume becomes active. Applications keep their snapped
 *  score/report; their resume link nulls out (onDelete: SetNull). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const owned = await prisma.resume.findFirst({ where: { id, userId: user.id } });
  if (!owned) return NextResponse.json({ error: "Resume not found" }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.resume.delete({ where: { id } });
    if (owned.isDefault) {
      const latest = await tx.resume.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
      if (latest) await tx.resume.update({ where: { id: latest.id }, data: { isDefault: true } });
    }
  });

  return NextResponse.json({ ok: true });
}
