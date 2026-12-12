import { prisma } from "./db";

/**
 * Cross-source duplicate detection for job postings.
 *
 * The same role is often posted on several portals (RemoteOK + LinkedIn +
 * SerpApi's Google results, ...). Ingestion marks later copies with
 * `duplicateOfId` pointing at the earliest (canonical) posting instead of
 * creating competing rows in listings. Duplicates are never deleted:
 * they stay queryable/auditable via the `duplicates` filter.
 */

const COMPANY_SUFFIXES = new Set([
  "inc", "llc", "ltd", "corp", "corporation", "gmbh", "company", "co",
  "srl", "bv", "pty", "sdn", "bhd", "sa", "ag", "oy", "ab",
]);

export function normalizeToTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function titleKeyOf(title: string): string {
  return normalizeToTokens(title).join(" ");
}

export function companyKeyOf(company: string): string {
  const tokens = normalizeToTokens(company);
  while (tokens.length > 1 && COMPANY_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function locationCompatible(a?: string | null, b?: string | null): boolean {
  if (!a?.trim() || !b?.trim()) return true;
  const tokensA = new Set(normalizeToTokens(a));
  const tokensB = new Set(normalizeToTokens(b));
  if (tokensA.has("remote") || tokensB.has("remote")) return true;
  // Compatible when they share at least one place token ("Berlin" vs
  // "Berlin, Germany") — guards against merging same-titled roles that
  // are genuinely different openings in different cities.
  for (const token of tokensA) if (tokensB.has(token)) return true;
  return false;
}

export interface DedupJobLike {
  id?: string;
  title: string;
  company: string;
  location?: string | null;
  url: string;
  titleKey?: string;
  companyKey?: string;
}

function canonicalUrl(url: string): string {
  return url.split("?")[0].replace(/\/$/, "").toLowerCase();
}

/** Is `candidate` a duplicate of the earlier posting `existing`? */
export function isDuplicateOf(candidate: DedupJobLike, existing: DedupJobLike): boolean {
  if (candidate.id && existing.id && candidate.id === existing.id) return false;

  if (canonicalUrl(candidate.url) === canonicalUrl(existing.url)) return true;

  const candTitleKey = candidate.titleKey || titleKeyOf(candidate.title);
  const existTitleKey = existing.titleKey || titleKeyOf(existing.title);
  const candCompanyKey = candidate.companyKey || companyKeyOf(candidate.company);
  const existCompanyKey = existing.companyKey || companyKeyOf(existing.company);

  if (!candTitleKey || !candCompanyKey || !existCompanyKey) return false;
  if (!locationCompatible(candidate.location, existing.location)) return false;

  if (candTitleKey === existTitleKey && candCompanyKey === existCompanyKey) return true;

  const titleSimilarity = jaccard(new Set(candTitleKey.split(" ")), new Set(existTitleKey.split(" ")));
  if (titleSimilarity < 0.85) return false;
  if (candCompanyKey === existCompanyKey) return true;
  const companySimilarity = jaccard(new Set(candCompanyKey.split(" ")), new Set(existCompanyKey.split(" ")));
  return companySimilarity >= 0.6;
}

/**
 * Find the earliest existing posting that `job` duplicates, if any.
 * Candidates are pre-filtered by exact title/company keys in the DB;
 * similarity is then checked in memory.
 */
export async function findDuplicateOf(job: DedupJobLike): Promise<string | null> {
  const titleKey = job.titleKey || titleKeyOf(job.title);
  const companyKey = job.companyKey || companyKeyOf(job.company);
  if (!titleKey || !companyKey) return null;

  const candidates = await prisma.job.findMany({
    where: {
      ...(job.id ? { NOT: { id: job.id } } : {}),
      OR: [{ titleKey }, { companyKey }],
    },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: { id: true, title: true, company: true, location: true, url: true, titleKey: true, companyKey: true },
  });

  for (const candidate of candidates) {
    if (isDuplicateOf(job, candidate)) return candidate.id;
  }
  return null;
}
