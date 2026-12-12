"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Upload (PDF/TXT) and paste-text forms for saving a cover letter template. */
export function CoverLetterForms() {
  const router = useRouter();
  const [uploadName, setUploadName] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadDone, setUploadDone] = useState<string | null>(null);

  const [pasteName, setPasteName] = useState("My Cover Letter");
  const [rawText, setRawText] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);

  async function submitUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadBusy(true);
    setUploadError(null);
    setUploadDone(null);
    const formEl = event.currentTarget;
    try {
      const response = await fetch("/api/cover-letters", { method: "POST", body: new FormData(formEl) });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        coverLetter?: { name: string };
        pages?: number;
      };
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
      setUploadDone(
        `Saved “${data.coverLetter?.name ?? "cover letter"}”${data.pages ? ` (${data.pages} page${data.pages === 1 ? "" : "s"})` : ""}.`,
      );
      setUploadName("");
      formEl.reset();
      router.refresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadBusy(false);
    }
  }

  async function submitPaste(event: React.FormEvent) {
    event.preventDefault();
    setPasteBusy(true);
    setPasteError(null);
    try {
      const response = await fetch("/api/cover-letters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: pasteName, rawText }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
      setRawText("");
      router.refresh();
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : String(err));
    } finally {
      setPasteBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none";

  return (
    <div className="space-y-4">
      <form onSubmit={submitUpload} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
        <h2 className="font-semibold">Upload cover letter file</h2>
        <p className="mt-1 text-sm text-stone-600">
          PDF text is extracted on the server (max 10 MB). Placeholders like <code>{"{{company}}"}</code>,{" "}
          <code>{"{{title}}"}</code> and <code>{"{{skills}}"}</code> are filled in per job when you tailor it.
        </p>
        <label className="mt-4 block text-sm font-medium text-stone-700">
          Name (optional — defaults to the file name)
          <input
            name="name"
            value={uploadName}
            onChange={(e) => setUploadName(e.target.value)}
            placeholder="e.g. Classic cover letter"
            className={inputClass}
          />
        </label>
        <label className="mt-4 block text-sm font-medium text-stone-700">
          PDF or TXT file
          <input
            name="file"
            type="file"
            required
            accept=".pdf,.txt,application/pdf,text/plain"
            className="mt-1 block w-full text-sm text-stone-700 file:mr-3 file:rounded file:border-0 file:bg-stone-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-stone-700"
          />
        </label>
        {uploadError && <p className="mt-2 text-sm text-red-700">{uploadError}</p>}
        {uploadDone && <p className="mt-2 text-sm font-medium text-emerald-700">{uploadDone}</p>}
        <button
          type="submit"
          disabled={uploadBusy}
          className="mt-4 rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
        >
          {uploadBusy ? "Extracting text…" : "Upload cover letter"}
        </button>
      </form>

      <form onSubmit={submitPaste} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
        <h2 className="font-semibold">…or paste a cover letter</h2>
        <label className="mt-4 block text-sm font-medium text-stone-700">
          Name
          <input value={pasteName} onChange={(e) => setPasteName(e.target.value)} className={inputClass} />
        </label>
        <label className="mt-4 block text-sm font-medium text-stone-700">
          Cover letter text
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            required
            rows={12}
            placeholder={"Dear {{hiringManager}},\n\n...your letter..."}
            className={`${inputClass} font-mono`}
          />
        </label>
        {pasteError && <p className="mt-2 text-sm text-red-700">{pasteError}</p>}
        <button
          type="submit"
          disabled={pasteBusy}
          className="mt-4 rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
        >
          {pasteBusy ? "Saving…" : "Save cover letter"}
        </button>
      </form>
    </div>
  );
}
