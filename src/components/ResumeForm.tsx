"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ResumeForm() {
  const router = useRouter();
  const [name, setName] = useState("My Resume");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/resumes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, rawText }),
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      setRawText("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <label className="block text-sm font-medium text-stone-700">
        Resume name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
        />
      </label>
      <label className="mt-4 block text-sm font-medium text-stone-700">
        Paste your resume text
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          required
          rows={12}
          placeholder="Paste your resume here… (PDF upload comes later; plain text works today — copy text out of your PDF/Word doc)"
          className="mt-1 w-full rounded border border-stone-300 px-3 py-2 font-mono text-sm focus:border-stone-900 focus:outline-none"
        />
      </label>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="mt-4 rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save resume & detect skills"}
      </button>
    </form>
  );
}
