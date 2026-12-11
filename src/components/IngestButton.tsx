"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function IngestButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function ingest() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/ingest", { method: "POST" });
      const data = (await response.json()) as {
        ok: boolean;
        results: { source: string; fetched: number; created: number; ok: boolean; message?: string }[];
      };
      const summary = data.results
        .map((r) => (r.ok ? `${r.source}: ${r.fetched} fetched, ${r.created} new` : `${r.source}: failed (${r.message ?? "unknown error"})`))
        .join(" · ");
      setMessage(summary);
      router.refresh();
    } catch (error) {
      setMessage(`Ingestion failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        onClick={ingest}
        disabled={busy}
        className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? "Fetching jobs…" : "Fetch latest jobs"}
      </button>
      {message && <p className="text-sm text-stone-600">{message}</p>}
    </div>
  );
}
