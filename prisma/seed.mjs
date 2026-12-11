// Seeds sample jobs (source = "seed") so the dashboard and matching
// have something to show before the first real ingestion run.
// Run with: docker compose run --rm app node prisma/seed.mjs
// (Locally, with Node >= 20 and DATABASE_URL set: npm run db:seed)
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const jobs = [
  {
    source: "seed",
    externalId: "seed-frontend-react",
    title: "Frontend Engineer (React/TypeScript)",
    company: "Acme Cloud",
    location: "Remote (EU)",
    remote: true,
    type: "full-time",
    description:
      "Build dashboards in React and TypeScript. Experience with Next.js, Tailwind CSS, REST APIs and PostgreSQL is a plus. Docker experience helpful.",
    url: "https://example.com/jobs/frontend-react",
    salaryMin: 70000,
    salaryMax: 95000,
    currency: "USD",
    tags: ["react", "typescript", "next.js", "tailwind css", "rest", "postgresql", "docker"],
  },
  {
    source: "seed",
    externalId: "seed-backend-python",
    title: "Backend Developer (Python)",
    company: "DataForge",
    location: "Remote (Worldwide)",
    remote: true,
    type: "full-time",
    description:
      "Design APIs with Python and FastAPI. PostgreSQL, Docker, Kubernetes and AWS experience preferred. CI/CD with GitHub Actions.",
    url: "https://example.com/jobs/backend-python",
    salaryMin: 80000,
    salaryMax: 110000,
    currency: "USD",
    tags: ["python", "fastapi", "postgresql", "docker", "kubernetes", "aws", "ci/cd"],
  },
  {
    source: "seed",
    externalId: "seed-fullstack-ts",
    title: "Full-Stack Developer",
    company: "Northwind Labs",
    location: "Berlin, DE (Hybrid)",
    remote: false,
    type: "full-time",
    description:
      "End-to-end features with Node.js, React, Prisma and PostgreSQL. Vue experience a bonus. You will deploy with Docker on Linux.",
    url: "https://example.com/jobs/fullstack",
    salaryMin: 65000,
    salaryMax: 85000,
    currency: "EUR",
    tags: ["node.js", "react", "prisma", "postgresql", "docker", "linux", "vue"],
  },
  {
    source: "seed",
    externalId: "seed-ml-engineer",
    title: "Machine Learning Engineer",
    company: "Helix AI",
    location: "Remote (US)",
    remote: true,
    type: "full-time",
    description:
      "Train and ship models with Python, PyTorch and pandas. MLOps with Kubernetes and Terraform. SQL required.",
    url: "https://example.com/jobs/ml-engineer",
    salaryMin: 120000,
    salaryMax: 160000,
    currency: "USD",
    tags: ["python", "pytorch", "pandas", "machine learning", "kubernetes", "terraform", "sql"],
  },
];

const sampleResumeText = `Jane Doe
Full-stack developer with 4 years of experience building web apps with
TypeScript, React, Next.js and Node.js. Backend work in Python (FastAPI).
Databases: PostgreSQL and SQL. Comfortable with Docker, Linux, Git and
CI/CD pipelines. Styling with Tailwind CSS. Interested in remote roles.`;

async function main() {
  for (const job of jobs) {
    await prisma.job.upsert({
      where: { source_externalId: { source: job.source, externalId: job.externalId } },
      update: job,
      create: job,
    });
  }

  const existing = await prisma.resume.findFirst({ where: { name: "Sample Resume (replace with yours)" } });
  if (!existing) {
    await prisma.resume.create({
      data: {
        name: "Sample Resume (replace with yours)",
        rawText: sampleResumeText,
        skills: ["typescript", "react", "next.js", "node.js", "python", "postgresql", "docker", "linux", "git", "ci/cd", "tailwind css", "sql"],
      },
    });
  }

  console.log(`Seeded ${jobs.length} jobs.`);
}

main()
  .finally(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
