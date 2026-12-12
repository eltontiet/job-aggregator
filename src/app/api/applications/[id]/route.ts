import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const STATUSES = ["saved", "applied", "interviewing", "offer", "rejected"];

/** PATCH /api/applications/:id { status?, notes? } — owner only. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const body = (await request.json()) as { status?: string; notes?: string };

  if (body.status !== undefined && !STATUSES.includes(body.status)) {
    return NextResponse.json(
      { error: `status must be one of: ${STATUSES.join(", ")}` },
      { status: 400 },
    );
  }

  const owned = await prisma.application.findFirst({ where: { id, userId: user.id } });
  if (!owned) return NextResponse.json({ error: "Application not found" }, { status: 404 });

  const application = await prisma.application.update({
    where: { id },
    data: {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
    },
    include: { job: true },
  });
  return NextResponse.json({ application });
}
