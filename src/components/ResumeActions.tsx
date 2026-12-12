"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Per-resume actions: make active (used for scoring) or delete. */
export function ResumeActions({ resumeId, isActive }: { resumeId: string; isActive: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function makeActive() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/resumes/${resumeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this resume? This cannot be undone. Applications saved with it keep their score snapshot.")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/resumes/${resumeId}`, { method: "DELETE" });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!isActive && (
        <button
          onClick={makeActive}
          disabled={busy}
          className="rounded border border-stone-900 px-3 py-1.5 text-sm font-medium text-stone-900 transition hover:bg-stone-900 hover:text-white disabled:opacity-60"
        >
          Make active
        </button>
      )}
      <button
        onClick={remove}
        disabled={busy}
        className="rounded border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60"
      >
        Delete
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
    </div>
  );
}
