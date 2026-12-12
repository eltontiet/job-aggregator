import { extractSkills } from "./skills";

export interface TailorableJob {
  title: string;
  company: string;
  description: string;
}

export interface TailoredCoverLetter {
  text: string;
  matchedSkills: string[];
  missingSkills: string[];
  replacedPlaceholders: string[];
}

interface MatchLike {
  matchedSkills: string[];
  missingSkills: string[];
}

/**
 * Rule-based cover-letter tailoring (v1):
 *  - substitutes common placeholders: {{company}}, [Job Title], {{skills}}...
 *  - personalises a generic greeting ("Dear Hiring Manager," -> company team)
 *  - inserts a short paragraph naming the skills the posting asks for that
 *    the resume genuinely evidences (matchedSkills) — never claims the
 *    missing ones; those are reported separately for the user to address
 *    honestly (e.g. a relevant project or learning in progress).
 */
export function tailorCoverLetter(
  template: string,
  job: TailorableJob,
  match: MatchLike | null,
  resumeSkills?: string[],
): TailoredCoverLetter {
  // Union tag-based matches with description skills the resume evidences
  // (tag matching alone misses skills only mentioned in the posting text).
  const describedSkills = extractSkills(`${job.title} ${job.description}`).filter(
    (s) => !resumeSkills || resumeSkills.includes(s),
  );
  const matchedSkills = [...new Set([...(match?.matchedSkills ?? []), ...describedSkills])];
  const missingSkills = match?.missingSkills ?? [];
  const replaced = new Set<string>();

  let text = template;
  const apply = (pattern: RegExp, replacement: string, label: string) => {
    if (pattern.test(text)) {
      replaced.add(label);
      text = text.replace(pattern, replacement);
    }
  };

  apply(/\{\{\s*company(Name)?\s*\}\}/gi, job.company, "company");
  apply(/\[(company|company name|organization|organisation)\b[^\]]*\]/gi, job.company, "company");
  apply(/\{\{\s*(jobTitle|title|role|position)\s*\}\}/gi, job.title, "job title");
  apply(/\[(job title|title|role|position)\b[^\]]*\]/gi, job.title, "job title");
  apply(/\{\{\s*hiringManager\s*\}\}/gi, `${job.company} hiring team`, "hiring manager");
  apply(/\{\{\s*skills\s*\}\}/gi, matchedSkills.join(", "), "skills");

  // Personalise a generic greeting on the first non-empty line.
  const lines = text.split("\n");
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstIdx >= 0 && /^Dear\b/i.test(lines[firstIdx].trim())) {
    const generic = /(hiring manager|hiring team|sir|madam|team|recruiter|\[)/i.test(lines[firstIdx]);
    if (generic && !lines[firstIdx].includes(job.company)) {
      lines[firstIdx] = `Dear ${job.company} hiring team,`;
      text = lines.join("\n");
    }
  }

  // Insert a matched-skills paragraph before the sign-off (or append).
  const lowerText = text.toLowerCase();
  const newSkills = matchedSkills.filter((s) => !lowerText.includes(s.toLowerCase())).slice(0, 5);
  if (newSkills.length > 0) {
    const list = newSkills.join(", ").replace(/, ([^,]*)$/, " and $1");
    const paragraph = `In particular, my experience with ${list} aligns closely with what you are looking for in a ${job.title}.`;
    const signoff = text.match(/\n(Sincerely|Best regards|Kind regards|Regards|Best|Thank you)[,\n]/i);
    if (signoff && signoff.index !== undefined) {
      text = `${text.slice(0, signoff.index)}\n${paragraph}\n${text.slice(signoff.index + 1)}`;
    } else {
      text = `${text.replace(/\s+$/, "")}\n\n${paragraph}`;
    }
  }

  return { text, matchedSkills, missingSkills, replacedPlaceholders: [...replaced] };
}
