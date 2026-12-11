// A curated vocabulary of skills/technologies used for:
//  1. detecting skills in resume text (Resume.skills)
//  2. scoring how well a job's description matches a resume
// Extend this list freely -- matching quality depends on it.

const SKILLS = [
  // Languages
  "typescript", "javascript", "python", "java", "c#", "c++", "c", "go", "golang",
  "rust", "ruby", "php", "swift", "kotlin", "scala", "sql", "r", "matlab",
  // Frontend
  "react", "next.js", "vue", "vue.js", "angular", "svelte", "html", "css",
  "tailwind css", "sass", "redux", "webpack", "vite",
  // Backend
  "node.js", "express", "fastapi", "django", "flask", "spring", "spring boot",
  ".net", "asp.net", "laravel", "rails", "graphql", "rest", "rest api", "restapis",
  "microservices", "prisma",
  // Data / DB
  "postgresql", "postgres", "mysql", "mongodb", "redis", "sqlite", "elasticsearch",
  "kafka", "rabbitmq", "pandas", "numpy", "spark", "snowflake", "bigquery",
  // DevOps / infra
  "docker", "kubernetes", "k8s", "terraform", "aws", "azure", "gcp", "google cloud",
  "ci/cd", "github actions", "jenkins", "gitlab", "linux", "nginx", "bash",
  // ML / data science
  "machine learning", "deep learning", "pytorch", "tensorflow", "scikit-learn",
  "nlp", "computer vision", "llm", "data analysis",
  // Tools & practices
  "git", "github", "gitlab", "jira", "agile", "scrum", "figma", "testing",
  "unit testing", "jest", "pytest", "unit-test",
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Detect which known skills appear in a piece of text (case-insensitive). */
export function extractSkills(text: string): string[] {
  const found: string[] = [];
  for (const skill of SKILLS) {
    const pattern = new RegExp(`(?<![a-z0-9])${escapeRegExp(skill)}(?![a-z0-9])`, "i");
    if (pattern.test(text)) found.push(skill);
  }
  return found;
}

export { SKILLS };
