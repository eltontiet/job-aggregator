import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { extractSkills } from "@/lib/skills";

export const dynamic = "force-dynamic";

export async function GET() {
  const resumes = await prisma.resume.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ resumes });
}

/** POST /api/resumes { name?, rawText } -> saves a resume and detects its skills. */
export async function POST(request: Request) {
  const body = (await request.json()) as { name?: string; rawText?: string };
  const rawText = body.rawText?.trim();
  if (!rawText) {
    return NextResponse.json({ error: "rawText is required" }, { status: 400 });
  }

  const resume = await prisma.resume.create({
    data: {
      name: body.name?.trim() || "My Resume",
      rawText,
      skills: extractSkills(rawText),
    },
  });
  return NextResponse.json({ resume }, { status: 201 });
}
