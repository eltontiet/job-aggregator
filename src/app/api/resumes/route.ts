import { NextResponse } from "next/server";
import { extractText } from "unpdf";
import { prisma } from "@/lib/db";
import { extractSkills } from "@/lib/skills";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export async function GET() {
  const resumes = await prisma.resume.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ resumes });
}

async function saveResume(name: string | undefined, rawText: string, pages?: number) {
  const resume = await prisma.resume.create({
    data: {
      name: name?.trim() || "My Resume",
      rawText,
      skills: extractSkills(rawText),
    },
  });
  return NextResponse.json({ resume, pages }, { status: 201 });
}

/**
 * POST /api/resumes
 *  - JSON { name?, rawText }                 -> pasted resume text
 *  - multipart/form-data { file, name? }     -> PDF (text extracted via unpdf) or .txt upload
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: "Could not parse the uploaded form" }, { status: 400 });
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "A file upload is required" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "The uploaded file is empty" }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "File is too large (max 10 MB)" }, { status: 413 });
    }

    const nameField = form.get("name");
    const requestedName = typeof nameField === "string" && nameField.trim() ? nameField : undefined;
    const baseName = file.name.replace(/\.[^.]+$/, "").trim() || undefined;

    let rawText = "";
    let pages: number | undefined;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isText = file.type.startsWith("text/") || file.name.toLowerCase().endsWith(".txt");

    try {
      if (isPdf) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await extractText(bytes, { mergePages: true });
        rawText = Array.isArray(result.text) ? result.text.join("\n") : result.text;
        pages = result.totalPages;
      } else if (isText) {
        rawText = await file.text();
      } else {
        return NextResponse.json(
          { error: "Unsupported file type — please upload a PDF or TXT file" },
          { status: 400 },
        );
      }
    } catch (error) {
      return NextResponse.json(
        {
          error: `Could not extract text from that file (${error instanceof Error ? error.message : String(error)}). If it is a scanned/image PDF, paste the text instead.`,
        },
        { status: 400 },
      );
    }

    rawText = rawText.trim();
    if (!rawText) {
      return NextResponse.json(
        {
          error:
            "No extractable text found in that file. Scanned/image-only PDFs need OCR — paste the text instead.",
        },
        { status: 400 },
      );
    }

    return saveResume(requestedName ?? baseName, rawText, pages);
  }

  let body: { name?: string; rawText?: string };
  try {
    body = (await request.json()) as { name?: string; rawText?: string };
  } catch {
    return NextResponse.json({ error: "Expected JSON { name?, rawText } or a file upload" }, { status: 400 });
  }

  const rawText = body.rawText?.trim();
  if (!rawText) {
    return NextResponse.json({ error: "rawText is required" }, { status: 400 });
  }
  return saveResume(body.name, rawText);
}
