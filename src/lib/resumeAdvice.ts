export interface ResumeSuggestion {
  category: string;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
}

interface ScoredJobLike {
  title: string;
  company: string;
  match: { score: number; missingSkills: string[] } | null;
}

const SEVERITY_ORDER: Record<ResumeSuggestion["severity"], number> = { high: 0, medium: 1, low: 2 };

const WEAK_PHRASES = [
  "responsible for",
  "worked on",
  "helped with",
  "assisted",
  "duties included",
  "was in charge of",
  "involved in",
];

/**
 * Rule-based resume improvement suggestions (v1, no LLM):
 * combines generic resume checks (quantification, sections, contact info,
 * weak phrasing, length) with job-market evidence — the skills your best
 * matching postings ask for that your resume doesn't mention yet.
 */
export function analyzeResume(
  resume: { rawText: string; skills: string[] },
  targetJobs: ScoredJobLike[],
): ResumeSuggestion[] {
  const suggestions: ResumeSuggestion[] = [];
  const text = resume.rawText;
  const lower = text.toLowerCase();

  // --- Evidence from target jobs: frequently missing skills ---
  const missingCounts = new Map<string, number>();
  let scoredJobs = 0;
  for (const job of targetJobs) {
    if (!job.match) continue;
    scoredJobs++;
    for (const skill of job.match.missingSkills) {
      missingCounts.set(skill, (missingCounts.get(skill) ?? 0) + 1);
    }
  }
  const topMissing = [...missingCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  if (topMissing.length > 0) {
    suggestions.push({
      category: "Target jobs",
      severity: topMissing[0][1] >= 3 ? "high" : "medium",
      title: "Add evidence of missing skills from your target jobs",
      detail:
        `Your top matching postings frequently ask for: ${topMissing
          .map(([skill, n]) => `${skill} (${n} of ${scoredJobs})`)
          .join(", ")}. ` +
        "Add a project, bullet, or certification that genuinely evidences each one you have — only list skills you can back up in an interview.",
    });
  }

  // --- Quantified impact ---
  const metricMatches = text.match(/\d+(?:\.\d+)?\s*(%|percent|x\b|k\b|users|customers|requests|ms|seconds?|hours?|days?|\$|€|£)/gi) ?? [];
  if (metricMatches.length < 3) {
    suggestions.push({
      category: "Impact",
      severity: "high",
      title: "Quantify your achievements",
      detail: `Found only ${metricMatches.length} quantified result(s) (numbers, %, $, time saved, users served...). Recruiters skim for evidence of impact — attach a metric to your strongest bullets, e.g. "cut deploy time from 20m to 3m" instead of "improved deploys".`,
    });
  }

  // --- Weak phrasing ---
  const weakFound = WEAK_PHRASES.filter((phrase) => lower.includes(phrase));
  if (weakFound.length > 0) {
    suggestions.push({
      category: "Wording",
      severity: "medium",
      title: "Replace weak duty phrasing with strong action verbs",
      detail: `Phrases like ${weakFound.map((p) => `"${p}"`).join(", ")} describe responsibilities, not accomplishments. Rewrite those bullets starting with a strong verb + object + result (Built, Led, Shipped, Reduced, Launched...).`,
    });
  }

  // --- Sections ---
  const sectionPatterns: { label: string; pattern: RegExp; why: string }[] = [
    { label: "Experience", pattern: /experience|employment history/, why: "most recruiters look here first" },
    { label: "Education", pattern: /\beducation\b/, why: "many postings filter on credentials" },
    { label: "Skills", pattern: /skills|technologies|tech stack/, why: "helps ATS keyword matching" },
  ];
  const missingSections = sectionPatterns.filter((s) => !s.pattern.test(lower));
  if (missingSections.length > 0) {
    suggestions.push({
      category: "Structure",
      severity: "medium",
      title: "Missing recognisable sections",
      detail: `No clear heading found for: ${missingSections.map((s) => `${s.label} (${s.why})`).join("; ")}. Use standard section headings so both humans and ATS parsers find them quickly.`,
    });
  }

  // --- Contact / links ---
  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
  const hasPhone = /(\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/.test(text);
  const hasLinkedIn = /linkedin\.com/i.test(text);
  const missingContact = [
    !hasEmail ? "email address" : null,
    !hasPhone ? "phone number" : null,
    !hasLinkedIn ? "LinkedIn URL" : null,
  ].filter(Boolean);
  if (missingContact.length > 0) {
    suggestions.push({
      category: "Contact",
      severity: "medium",
      title: "Add missing contact details",
      detail: `Not found: ${missingContact.join(", ")}. Put them in the header so a recruiter never has to hunt for how to reach you.`,
    });
  }
  if (!/github\.com|gitlab\.com|portfolio|behance|dribbble/i.test(text)) {
    suggestions.push({
      category: "Links",
      severity: "low",
      title: "Link evidence of your work",
      detail:
        "No GitHub/GitLab/portfolio link found. If you have public work, code, or projects, a link in the header is quick credibility — skip this if your work is under NDA.",
    });
  }

  // --- Length ---
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (wordCount < 180) {
    suggestions.push({
      category: "Length",
      severity: "medium",
      title: "Resume looks thin",
      detail: `Only ~${wordCount} words detected. Expand your strongest bullets with scope (team size, users, stack) and outcomes, and consider a Projects section if experience is early-career.`,
    });
  } else if (wordCount > 1300) {
    suggestions.push({
      category: "Length",
      severity: "low",
      title: "Resume is long",
      detail: `~${wordCount} words detected. For most roles 1–2 pages is ideal — cut older or less relevant bullets first and keep the quantified highlights.`,
    });
  }

  // --- Detected skills breadth ---
  if (resume.skills.length < 5) {
    suggestions.push({
      category: "Skills",
      severity: "medium",
      title: "Few recognisable skills detected",
      detail: `Only ${resume.skills.length} known skill(s) were detected in the text (e.g. ${resume.skills.slice(0, 5).join(", ") || "none"}). Name your actual tools/technologies explicitly in experience bullets or a Skills section — ATS systems match on exact terms.`,
    });
  }

  return suggestions.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
