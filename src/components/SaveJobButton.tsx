"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function SaveJobButton({
  jobId,
  resumeId,
  label,
}: {
  jobId: string;
  resumeId?: string;
  label?: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save() {
    setState("saving");
    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(resumeId ? { jobId, resumeId } : { jobId }),
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      setState("saved");
      router.refresh();
    } catch {
      setState("error");
    }
  }

  if (state === "saved") {
    return <span className="text-sm font-medium text-emerald-700">Saved to Applications ✓</span>;
  }

  return (
    <button
      onClick={save}
      disabled={state === "saving"}
      className="rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
    >
      {state === "saving" ? "Saving…" : state === "error" ? "Retry save" : (label ?? "Save & track this job")}
    </button>
  );
}
