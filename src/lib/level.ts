export const LEVELS = [
  "intern",
  "junior",
  "mid",
  "senior",
  "lead",
  "staff",
  "principal",
  "executive",
  "unknown",
] as const;

export type Level = (typeof LEVELS)[number];

export const LEVEL_FILTERS: { value: Level; label: string }[] = [
  { value: "intern", label: "Intern" },
  { value: "junior", label: "Junior" },
  { value: "mid", label: "Mid-level" },
  { value: "senior", label: "Senior" },
  { value: "lead", label: "Lead" },
  { value: "staff", label: "Staff" },
  { value: "principal", label: "Principal" },
  { value: "executive", label: "Executive / leadership" },
  { value: "unknown", label: "Unspecified" },
];

/**
 * Detect role seniority from the job title. Title-only by design:
 * descriptions mention levels too loosely ("work with senior engineers")
 * and would create false positives. Titles without a signal are "unknown"
 * (most plain "Software Engineer" postings), which the UI labels Unspecified.
 * Order matters: more specific senior titles win over generic ones
 * ("Senior Staff Engineer" -> staff, "Principal" beats "Lead").
 */
export function detectLevel(title: string): Level {
  const t = ` ${title.toLowerCase()} `;
  const has = (re: RegExp) => re.test(t);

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
