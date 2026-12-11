"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ResumeUploadForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);

    const formEl = event.currentTarget;
    const formData = new FormData(formEl);

    try {
      const response = await fetch("/api/resumes", { method: "POST", body: formData });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        resume?: { name: string; skills: string[] };
        pages?: number;
      };
      if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);

      const skillCount = data.resume?.skills.length ?? 0;
      setDone(
        `Saved “${data.resume?.name ?? "resume"}”${data.pages ? ` (${data.pages} page${data.pages === 1 ? "" : "s"})` : ""} — ${skillCount} skill${skillCount === 1 ? "" : "s"} detected.`,
      );
      setName("");
      formEl.reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <h2 className="font-semibold">Upload resume file</h2>
      <p className="mt-1 text-sm text-stone-600">
        PDF text is extracted on the server (max 10 MB). Scanned/image-only PDFs have no text layer — paste the text below instead.
      </p>
      <label className="mt-4 block text-sm font-medium text-stone-700">
        Resume name (optional — defaults to the file name)
        <input
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. My Resume v3"
          className="mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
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
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {done && <p className="mt-2 text-sm font-medium text-emerald-700">{done}</p>}
      <button
        type="submit"
        disabled={busy}
        className="mt-4 rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
      >
        {busy ? "Extracting text…" : "Upload & detect skills"}
      </button>
    </form>
  );
}
