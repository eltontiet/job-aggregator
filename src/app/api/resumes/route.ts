import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { extractUploadFile, UploadError } from "@/lib/extract";
import { extractSkills } from "@/lib/skills";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const resumes = await prisma.resume.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ resumes });
}

/**
 * POST /api/resumes
 *  - JSON { name?, rawText }                 -> pasted resume text
 *  - multipart/form-data { file, name? }     -> PDF (text extracted via unpdf) or .txt upload
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const contentType = request.headers.get("content-type") ?? "";

  const save = async (name: string | undefined, rawText: string, pages?: number) => {
    // A new resume becomes active only when the user has none chosen yet;
    // otherwise the explicitly selected resume stays active.
    const hasDefault = await prisma.resume.findFirst({ where: { userId: user.id, isDefault: true }, select: { id: true } });
    const resume = await prisma.resume.create({
      data: {
        userId: user.id,
        name: name?.trim() || "My Resume",
        rawText,
        skills: extractSkills(rawText),
        isDefault: !hasDefault,
      },
    });
    return NextResponse.json({ resume, pages }, { status: 201 });
  };

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Could not parse the uploaded form" }, { status: 400 });

    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "A file upload is required" }, { status: 400 });
    }
    const nameField = form.get("name");
    const requestedName = typeof nameField === "string" && nameField.trim() ? nameField : undefined;
    const baseName = file.name.replace(/\.[^.]+$/, "").trim() || undefined;

    try {
      const { text, pages } = await extractUploadFile(file);
      return save(requestedName ?? baseName, text, pages);
    } catch (error) {
      if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
  }

  const body = (await request.json().catch(() => null)) as { name?: string; rawText?: string } | null;
  if (!body) {
    return NextResponse.json({ error: "Expected JSON { name?, rawText } or a file upload" }, { status: 400 });
  }
  const rawText = body.rawText?.trim();
  if (!rawText) {
    return NextResponse.json({ error: "rawText is required" }, { status: 400 });
  }
  return save(body.name, rawText);
}
