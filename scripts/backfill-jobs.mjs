// Backfills Job.level / titleKey / companyKey and marks cross-source
// duplicates (duplicateOfId) for postings ingested before those fields
// existed. The logic mirrors src/lib/level.ts and src/lib/dedup.ts —
// keep them in sync if the rules change.
// Run: node scripts/backfill-jobs.mjs   (DATABASE_URL must be set)
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// --- copied from src/lib/level.ts ---
function detectLevel(title) {
  const t = ` ${title.toLowerCase()} `;
  const has = (re) => re.test(t);
  if (has(/\b(intern|internship|co-op|coop|working student|trainee)\b/)) return "intern";
  if (has(/\b(chief|vice president|\bvp\b|director|head of|cto|cio|cpo|founder|partner)\b/)) return "executive";
  if (has(/\b(principal|distinguished|member of technical staff|\bmts\b)\b/)) return "principal";
  if (has(/\bstaff\b/)) return "staff";
  if (has(/\b(lead|leader)\b/)) return "lead";
  if (has(/\b(senior|snr)\b/) || /\bsr\.?\b/.test(t)) return "senior";
  if (has(/\bjunior\b/) || /\bjr\.?\b/.test(t)) return "junior";
  if (has(/\b(mid[- ]level|intermediate)\b/)) return "mid";
  return "unknown";
}

// --- copied from src/lib/dedup.ts ---
const COMPANY_SUFFIXES = new Set([
  "inc", "llc", "ltd", "corp", "corporation", "gmbh", "company", "co",
  "srl", "bv", "pty", "sdn", "bhd", "sa", "ag", "oy", "ab",
]);

function tokensOf(text) {
  return text.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").split(/\s+/).filter(Boolean);
}
function titleKeyOf(title) {
  return tokensOf(title).join(" ");
}
function companyKeyOf(company) {
  const tokens = tokensOf(company);
  while (tokens.length > 1 && COMPANY_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}
function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  const union = a.size + b.size - n;
  return union === 0 ? 0 : n / union;
}
function locationCompatible(a, b) {
  if (!a?.trim() || !b?.trim()) return true;
  const ta = new Set(tokensOf(a));
  const tb = new Set(tokensOf(b));
  if (ta.has("remote") || tb.has("remote")) return true;
  for (const t of ta) if (tb.has(t)) return true;
  return false;
}
function canonicalUrl(url) {
  return url.split("?")[0].replace(/\/$/, "").toLowerCase();
}
function isDuplicateOf(candidate, existing) {
  if (canonicalUrl(candidate.url) === canonicalUrl(existing.url)) return true;
  if (!candidate.titleKey || !candidate.companyKey || !existing.companyKey) return false;
  if (!locationCompatible(candidate.location, existing.location)) return false;
  if (candidate.titleKey === existing.titleKey && candidate.companyKey === existing.companyKey) return true;
  const titleSim = jaccard(new Set(candidate.titleKey.split(" ")), new Set(existing.titleKey.split(" ")));
  if (titleSim < 0.85) return false;
  if (candidate.companyKey === existing.companyKey) return true;
  return jaccard(new Set(candidate.companyKey.split(" ")), new Set(existing.companyKey.split(" "))) >= 0.6;
}

// --- backfill ---
const jobs = await prisma.job.findMany({
  orderBy: { createdAt: "asc" },
  select: { id: true, title: true, company: true, location: true, url: true, level: true, titleKey: true, companyKey: true, duplicateOfId: true },
});

let updated = 0;
const canonicals = [];

for (const job of jobs) {
  const enriched = { ...job, level: detectLevel(job.title), titleKey: titleKeyOf(job.title), companyKey: companyKeyOf(job.company) };
  const canonical = canonicals.find((c) => isDuplicateOf(enriched, c)) ?? null;
  const duplicateOfId = canonical ? canonical.id : null;
  if (!canonical) canonicals.push(enriched);

  if (job.level !== enriched.level || job.titleKey !== enriched.titleKey || job.companyKey !== enriched.companyKey || job.duplicateOfId !== duplicateOfId) {
    await prisma.job.update({ where: { id: job.id }, data: { level: enriched.level, titleKey: enriched.titleKey, companyKey: enriched.companyKey, duplicateOfId } });
    updated++;
  }
}

console.log(`Processed ${jobs.length} jobs: ${updated} updated, ${canonicals.length} canonical, ${jobs.length - canonicals.length} duplicates marked.`);
await prisma.$disconnect();
