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

// Repair stored descriptions that were flattened to one paragraph by the
// old stripHtml: split inline bullets onto their own lines, give run-in
// section headings their own paragraph, normalise whitespace. Mirrors the
// plain-text half of htmlToText in src/lib/sources/types.ts.
const SECTION_HEADINGS = [
  "Key Responsibilities", "Responsibilities", "Requirements", "Qualifications",
  "What you'll do", "What you bring", "What you'll bring", "About the role",
  "About us", "About the team", "The role", "The opportunity", "Our team",
  "Who you are", "What we offer", "Why join us", "Benefits", "Perks",
  "Skills required", "Job description",
];
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function convertHtmlOnce(input) {
  let t = input
    .replace(/\r\n?/g, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/li\s*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|section|article|tr|h[1-6]|blockquote|ul|ol)\s*>/gi, "\n")
    .replace(/<(p|div|section|article|h[1-6]|blockquote|ul|ol)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  t = t
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&hellip;/gi, "…")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&ldquo;/gi, "“")
    .replace(/&rdquo;/gi, "”")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
  return t;
}
function reformatPlainText(text) {
  if (!text) return text;
  // Two passes handle double-encoded markup (&lt;p&gt;...) like the TS formatter.
  let t = convertHtmlOnce(convertHtmlOnce(text));
  t = t.replace(/[ \t]*•[ \t]*/g, "\n• ");
  for (const heading of SECTION_HEADINGS) {
    const pattern = new RegExp(`(^|\\s)(${escapeRegExp(heading)})(\\s*:)?(?=\\s+[A-Z0-9])`, "g");
    t = t.replace(pattern, (_m, before, term, colon) => `${before}\n\n${term}${colon ?? ""}`);
  }
  const lines = [];
  for (const rawLine of t.split("\n")) {
    const line = rawLine.replace(/[ \t\u00A0]+/g, " ").trim();
    if (line === "") {
      if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
    } else {
      lines.push(line);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

// --- backfill ---
const jobs = await prisma.job.findMany({
  orderBy: { createdAt: "asc" },
  select: { id: true, title: true, company: true, location: true, latitude: true, longitude: true, url: true, description: true, level: true, titleKey: true, companyKey: true, duplicateOfId: true },
});

let updated = 0;
const canonicals = [];

for (const job of jobs) {
  const enriched = { ...job, description: reformatPlainText(job.description ?? ""), level: detectLevel(job.title), titleKey: titleKeyOf(job.title), companyKey: companyKeyOf(job.company) };
  const canonical = canonicals.find((c) => isDuplicateOf(enriched, c)) ?? null;
  const duplicateOfId = canonical ? canonical.id : null;
  if (!canonical) canonicals.push(enriched);

  if (job.level !== enriched.level || job.titleKey !== enriched.titleKey || job.companyKey !== enriched.companyKey || job.duplicateOfId !== duplicateOfId || job.description !== enriched.description) {
    await prisma.job.update({ where: { id: job.id }, data: { description: enriched.description, level: enriched.level, titleKey: enriched.titleKey, companyKey: enriched.companyKey, duplicateOfId } });
    updated++;
  }
}

// Geocode missing coordinates via Nominatim (Photon times out from our
// Docker network — verified 2026-12-12; Nominatim policy is 1 req/s, so
// fetches are sequential with a delay; results are cached in
// GeocodedLocation and propagated to all rows sharing the label).
function normalizeKey(label) {
  return label.toLowerCase().replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
}
const isGeocodable = (label) =>
  label &&
  label
    .toLowerCase()
    .replace(/\b(remote|worldwide|anywhere|hybrid|on-?site|onsite)\b/g, " ")
    .replace(/[^a-zà-ÿ\s'-]/gi, " ")
    .trim().length >= 2;

const missingLabels = await prisma.job.groupBy({
  by: ["location"],
  where: { latitude: null, location: { not: null } },
});
const geocodable = missingLabels.map((r) => r.location).filter(isGeocodable);

// 1) Propagate coordinates from rows that already have them (e.g. JSearch).
const donorByLabel = new Map();
for (const job of jobs) {
  if (job.location && job.latitude != null && job.longitude != null && !donorByLabel.has(job.location)) {
    donorByLabel.set(job.location, { lat: job.latitude, lon: job.longitude });
  }
}
let propagatedLabels = 0;
const remaining = [];
for (const label of geocodable) {
  const donor = donorByLabel.get(label);
  if (donor) {
    propagatedLabels++;
    await prisma.job.updateMany({ where: { location: label, latitude: null }, data: { latitude: donor.lat, longitude: donor.lon } });
  } else {
    remaining.push(label);
  }
}

// 2) Geocode the rest sequentially via Nominatim (1 req/s), with cache.
let geocodedLabels = 0;
for (const label of remaining) {
  const key = normalizeKey(label);
  const cached = await prisma.geocodedLocation.findUnique({ where: { key } });
  let coords = cached?.found ? { lat: cached.latitude, lon: cached.longitude } : null;
  if (!cached) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(label)}`, {
        headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
      });
      if (res.ok) {
        const results = await res.json();
        const first = results?.[0];
        if (first?.lat && first?.lon) coords = { lat: parseFloat(first.lat), lon: parseFloat(first.lon) };
        await prisma.geocodedLocation.upsert({
          where: { key },
          update: { latitude: coords?.lat ?? 0, longitude: coords?.lon ?? 0, found: coords !== null },
          create: { key, label, latitude: coords?.lat ?? 0, longitude: coords?.lon ?? 0, found: coords !== null },
        });
      }
    } catch {
      // Transient failure: leave uncached for a later retry.
    }
    await new Promise((r) => setTimeout(r, 1100));
  }
  if (!coords) continue;
  geocodedLabels++;
  await prisma.job.updateMany({
    where: { location: label, latitude: null },
    data: { latitude: coords.lat, longitude: coords.lon },
  });
}

console.log(`Processed ${jobs.length} jobs: ${updated} updated, ${canonicals.length} canonical, ${jobs.length - canonicals.length} duplicates marked. Coordinates: propagated ${propagatedLabels} labels, geocoded ${geocodedLabels}/${remaining.length} remaining distinct locations.`);
await prisma.$disconnect();
