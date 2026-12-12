import { extractText } from "unpdf";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export class UploadError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Extract plain text from an uploaded PDF (via unpdf) or TXT file.
 * Throws UploadError with a user-facing message on any failure
 * (unsupported type, empty, too large, no extractable text, corrupt PDF).
 */
export async function extractUploadFile(file: File): Promise<{ text: string; pages?: number }> {
  if (file.size === 0) throw new UploadError("The uploaded file is empty");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("File is too large (max 10 MB)", 413);

  const name = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || name.endsWith(".pdf");
  const isText = file.type.startsWith("text/") || name.endsWith(".txt");

  let rawText = "";
  let pages: number | undefined;

  try {
    if (isPdf) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await extractText(bytes, { mergePages: true });
      rawText = Array.isArray(result.text) ? result.text.join("\n") : result.text;
      pages = result.totalPages;
    } else if (isText) {
      rawText = await file.text();
    } else {
      throw new UploadError("Unsupported file type — please upload a PDF or TXT file");
    }
  } catch (error) {
    if (error instanceof UploadError) throw error;
    throw new UploadError(
      `Could not extract text from that file (${error instanceof Error ? error.message : String(error)}). ` +
        "If it is a scanned/image PDF, paste the text instead.",
    );
  }

  const text = rawText.trim();
  if (!text) {
    throw new UploadError(
      "No extractable text found in that file. Scanned/image-only PDFs need OCR — paste the text instead.",
    );
  }
  return { text, pages };
}
