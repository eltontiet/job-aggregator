import { NextResponse } from "next/server";
import { createSession, hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: string; password?: string; name?: string };
  const email = body.email?.trim().toLowerCase() ?? "";
  const password = body.password ?? "";

  if (!/.+@.+\..+/.test(email)) {
    return NextResponse.json({ error: "Please enter a valid email address" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters" }, { status: 400 });
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json({ error: "An account with that email already exists" }, { status: 409 });
  }

  const isFirstUser = (await prisma.user.count()) === 0;
  const user = await prisma.user.create({
    data: { email, name: body.name?.trim() || null, passwordHash: await hashPassword(password) },
  });

  // Pre-auth legacy rows (sample resume etc. with userId = null) are claimed
  // by the first registered user so existing demo data stays visible to them.
  if (isFirstUser) {
    await prisma.resume.updateMany({ where: { userId: null }, data: { userId: user.id } });
    await prisma.coverLetter.updateMany({ where: { userId: null }, data: { userId: user.id } });
    await prisma.searchProfile.updateMany({ where: { userId: null }, data: { userId: user.id } });
    await prisma.application.updateMany({ where: { userId: null }, data: { userId: user.id } });
  }

  await createSession(user.id);
  return NextResponse.json({ user: { id: user.id, email: user.email, name: user.name } }, { status: 201 });
}
