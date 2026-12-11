import { extractSkills } from "./skills";

export interface MatchReport {
  /** 0-100 overall match. */
  score: number;
  /** Skills the job asks for that your resume already evidences. */
  matchedSkills: string[];
  /** Skills the job asks for that are missing from your resume. */
  missingSkills: string[];
  summary: string;
}

type JobLike = {
  title: string;
  description: string;
  tags: string[];
};

type ResumeLike = {
  rawText: string;
  skills: string[];
};

/**
 * Rule-based match scoring (v1). Deliberately simple and explainable:
 *   60% - share of the job's tags/skills present in the resume
 *   40% - share of skills mentioned in the job description present in the resume
 * Swap or augment this with an LLM/embedding scorer later without
 * changing the MatchReport shape consumed by the UI.
 */
export function scoreJobAgainstResume(job: JobLike, resume: ResumeLike | null): MatchReport | null {
  if (!resume) return null;

  const resumeSkills = new Set(resume.skills.map((s) => s.toLowerCase()));
  const tags = job.tags.map((t) => t.toLowerCase()).filter(Boolean);

  const matchedSkills = tags.filter((t) => resumeSkills.has(t) || extractSkills(resume.rawText).includes(t));
  const missingSkills = tags.filter((t) => !matchedSkills.includes(t));

  const tagScore = tags.length === 0 ? 0.5 : matchedSkills.length / tags.length;

  const descriptionSkills = extractSkills(`${job.title} ${job.description}`);
  const describedMatch =
    descriptionSkills.length === 0
      ? 0.5
      : descriptionSkills.filter((s) => resumeSkills.has(s)).length / descriptionSkills.length;

  const score = Math.round((tagScore * 0.6 + describedMatch * 0.4) * 100);

  const summary =
    missingSkills.length === 0
      ? "Strong match: your resume evidences the skills this posting asks for."
      : `Missing ${missingSkills.length} listed skill(s): ${missingSkills.join(", ")}. Consider adding evidence of these, or learning/projects that demonstrate them.`;

  return { score, matchedSkills, missingSkills, summary };
}
