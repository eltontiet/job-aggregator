/** A job posting normalised from any external source into our schema. */
export interface NormalizedJob {
  source: string;
  externalId: string;
  title: string;
  company: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  remote: boolean;
  type?: string;
  description: string;
  url: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  tags: string[];
  postedAt?: Date;
}

/**
 * Paging control supplied by ingestion so adapters can stop early:
 * once a whole page is already known locally, or everything on the page
 * is older than the fetch window, deeper pages only burn API quota.
 */
export interface FetchPageContext {
  /** Jobs posted before this instant are outside the fetch window. */
  cutoff: Date;
  /** True when the posting is already in our DB (this source or a cross-source equivalent). */
  isKnown: (job: NormalizedJob) => Promise<boolean>;
}

export interface JobSource {
  id: string;
  label: string;
  /**
   * Fetch postings, optionally biased to the user's location label
   * (e.g. "Berlin, Germany"). Portal/aggregator sources pass it to their
   * search APIs; global boards (RemoteOK/Arbeitnow) may ignore it.
   * Paginated sources use `pageContext` to stop at known/expired pages.
   */
  fetchJobs(location?: string, pageContext?: FetchPageContext): Promise<NormalizedJob[]>;
}

const SECTION_HEADINGS = [
  "Key Responsibilities",
  "Responsibilities",
  "Requirements",
  "Qualifications",
  "What you'll do",
  "What you bring",
  "What you'll bring",
  "About the role",
  "About us",
  "About the team",
  "The role",
  "The opportunity",
  "Our team",
  "Who you are",
  "What we offer",
  "Why join us",
  "Benefits",
  "Perks",
  "Skills required",
  "Job description",
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Convert a source-supplied HTML description to readable plain text that
 * PRESERVES structure: block tags and <br> become line breaks, list items
 * become "• " bullets, entities are decoded, and run-in section headings
 * in plain-text sources get their own paragraph. (The previous version
 * collapsed everything to one paragraph.)
 */
function convertOnce(html: string | undefined | null): string {
  if (!html) return "";
  let text = html
    .replace(/\r\n?/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/li\s*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|section|article|tr|h[1-6]|blockquote|ul|ol)\s*>/gi, "\n")
    .replace(/<(p|div|section|article|h[1-6]|blockquote|ul|ol)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  // Entities (amp last so &amp;lt; stays literal text, not a tag).
  text = text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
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

  // Plain-text sources often inline bullets/headings without markup.
  text = text.replace(/[ \t]*•[ \t]*/g, "\n• ");
  for (const heading of SECTION_HEADINGS) {
    const pattern = new RegExp(`(^|\\s)(${escapeRegExp(heading)})(\\s*:)?(?=\\s+[A-Z0-9])`, "g");
    text = text.replace(pattern, (_match, before: string, term: string, colon?: string) => `${before}\n\n${term}${colon ?? ""}`);
  }

  // Normalise lines: collapse horizontal whitespace (incl. NBSP), trim,
  // and collapse 3+ blank lines to a single paragraph break.
  const lines: string[] = [];
  for (const rawLine of text.split("\n")) {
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

/**
 * Some sources double-encode their HTML (Arbeitnow sends `&lt;p&gt;...`):
 * decoding entities then yields literal tags as text. Run a second pass
 * when tag-like markup survives the first, so it converts to breaks too.
 */
export function htmlToText(html: string | undefined | null): string {
  const once = convertOnce(html);
  return /<\/?[a-z][^>]*>/i.test(once) ? convertOnce(once) : once;
}

/** Backwards-compatible alias (all adapters import `stripHtml`). */
export function stripHtml(html: string | undefined | null): string {
  return htmlToText(html);
}

function toDate(value: unknown): Date | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  // Arbeitnow reports epoch *seconds*; treat implausibly small numbers as seconds.
  const ms = typeof value === "number" && value < 1e11 ? value * 1000 : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export { toDate };
