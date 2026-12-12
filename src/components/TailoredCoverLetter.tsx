"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface TailorResponse {
  tailoredText: string;
  matchScore: number | null;
  matchedSkills: string[];
  missingSkills: string[];
  replacedPlaceholders: string[];
  job: { title: string; company: string };
}

/** Generates a per-job tailored cover letter from the user's saved template. */
export function TailoredCoverLetter({ jobId }: { jobId: string }) {
  const [hasLetter, setHasLetter] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TailorResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/cover-letters")
      .then((r) => r.json())
      .then((data: { coverLetters?: unknown[] }) => {
        if (!cancelled) setHasLetter((data.coverLetters?.length ?? 0) > 0);
      })
      .catch(() => {
        if (!cancelled) setHasLetter(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function generate() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const response = await fetch("/api/cover-letters/tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      const data = (await response.json().catch(() => ({}))) as TailorResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!result) return;
    const blob = new Blob([result.tailoredText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cover-letter-${result.job.company.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    if (!result) return;
    await navigator.clipboard.writeText(result.tailoredText).catch(() => undefined);
    setCopied(true);
  }

  if (hasLetter === false) {
    return (
      <section className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
        <h2 className="text-lg font-semibold">Tailored cover letter</h2>
        <p className="mt-2 text-sm text-stone-600">
          You haven&apos;t saved a cover letter yet.{" "}
          <Link href="/cover-letters" className="font-medium text-stone-900 underline">
            Upload or paste one
          </Link>{" "}
          and it can be tailored to this posting automatically.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Tailored cover letter</h2>
        <button
          onClick={generate}
          disabled={busy || hasLetter === null}
          className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
        >
          {busy ? "Tailoring…" : result ? "Regenerate" : "Generate tailored letter"}
        </button>
      </div>
      <p className="mt-1 text-sm text-stone-600">
        Uses your latest cover letter, fills company/title placeholders, and highlights skills from your resume that this posting asks for.
      </p>

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      {result && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2 text-xs">
            {result.matchScore !== null && (
              <span className="rounded bg-emerald-100 px-2 py-1 font-medium text-emerald-800">{result.matchScore}% resume match</span>
            )}
            {result.matchedSkills.length > 0 && (
              <span className="rounded bg-stone-100 px-2 py-1 text-stone-700">
                Highlighted: {result.matchedSkills.slice(0, 6).join(", ")}
              </span>
            )}
            {result.missingSkills.length > 0 && (
              <span className="rounded bg-amber-100 px-2 py-1 text-amber-800">
                Not evidenced in resume (address honestly or omit): {result.missingSkills.slice(0, 6).join(", ")}
              </span>
            )}
          </div>
          <textarea
            readOnly
            value={result.tailoredText}
            rows={16}
            className="w-full rounded border border-stone-300 bg-stone-50 px-3 py-2 font-mono text-sm focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              onClick={copy}
              className="rounded border border-stone-900 px-3 py-1.5 text-sm font-medium text-stone-900 transition hover:bg-stone-900 hover:text-white"
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
            <button
              onClick={download}
              className="rounded border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
            >
              Download .txt
            </button>
          </div>
          <p className="text-xs text-stone-500">
            Review before sending — this is a draft generated from your template, not a substitute for reading the posting.
          </p>
        </div>
      )}
    </section>
  );
}
