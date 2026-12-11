export function matchColor(score: number): string {
  if (score >= 70) return "bg-emerald-100 text-emerald-800 ring-emerald-600/20";
  if (score >= 40) return "bg-amber-100 text-amber-800 ring-amber-600/20";
  return "bg-stone-200 text-stone-700 ring-stone-600/20";
}

export function MatchBadge({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${matchColor(score)}`}
      title="Match against your latest resume"
    >
      {score}% match
    </span>
  );
}
