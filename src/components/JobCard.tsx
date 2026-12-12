import Link from "next/link";
import { MatchBadge } from "./MatchBadge";

export interface JobCardData {
  id: string;
  title: string;
  company: string;
  location: string | null;
  remote: boolean;
  type: string | null;
  url: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  tags: string[];
  source: string;
  level?: string;
  distanceKm?: number | null;
  duplicateOfId?: string | null;
  createdAt: Date;
}

function formatSalary(job: JobCardData): string | null {
  if (!job.salaryMin && !job.salaryMax) return null;
  const fmt = (n: number) => n.toLocaleString("en-US");
  const range = job.salaryMin && job.salaryMax ? `${fmt(job.salaryMin)}–${fmt(job.salaryMax)}` : fmt(job.salaryMin ?? job.salaryMax ?? 0);
  return `${range}${job.currency ? ` ${job.currency}` : ""}`;
}

export function JobCard({ job, matchScore }: { job: JobCardData; matchScore?: number | null }) {
  const salary = formatSalary(job);
  return (
    <article className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200 transition hover:ring-stone-400">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            <Link href={`/jobs/${job.id}`} className="hover:underline">
              {job.title}
            </Link>
          </h3>
          <p className="text-sm text-stone-600">
            {job.company}
            {job.location ? ` · ${job.location}` : ""}
            {job.remote ? " · Remote" : ""}
            {job.type ? ` · ${job.type}` : ""}
          </p>
        </div>
        <MatchBadge score={matchScore} />
      </div>
      {job.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {job.tags.slice(0, 8).map((tag) => (
            <span key={tag} className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
              {tag}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-4 text-xs text-stone-500">
        <span>via {job.source}</span>
        {job.distanceKm != null && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-800">{Math.round(job.distanceKm)} km away</span>
        )}
        {job.duplicateOfId && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800" title="Same posting also found on another source — see the canonical listing">
            Duplicate posting
          </span>
        )}
        {salary && <span>{salary}</span>}
        <a href={job.url} target="_blank" rel="noreferrer" className="font-medium text-stone-900 hover:underline">
          View original posting ↗
        </a>
      </div>
    </article>
  );
}
