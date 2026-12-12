import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CoverLetterForms } from "@/components/CoverLetterForms";

export const dynamic = "force-dynamic";

export default async function CoverLettersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const coverLetters = await prisma.coverLetter.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cover Letters</h1>
        <p className="mt-1 text-sm text-stone-600">
          Save a cover letter template here. On any job page you can then generate a version tailored to that
          posting — placeholders filled in and your evidenced skills highlighted. The latest saved letter is used by default.
        </p>
      </div>

      <CoverLetterForms />

      {coverLetters.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Saved cover letters</h2>
          {coverLetters.map((letter, index) => (
            <article key={letter.id} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">
                  {letter.name}
                  {index === 0 && (
                    <span className="ml-2 rounded bg-stone-900 px-2 py-0.5 text-xs font-medium text-white">latest — used for tailoring</span>
                  )}
                </h3>
                <span className="text-xs text-stone-500">saved {letter.createdAt.toLocaleString()}</span>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-stone-700 hover:underline">View text</summary>
                <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-3 font-mono text-xs text-stone-700 ring-1 ring-stone-200">
                  {letter.rawText}
                </pre>
              </details>
            </article>
          ))}
          <p className="text-sm text-stone-600">
            Ready to tailor one? Open any posting in{" "}
            <Link href="/jobs" className="font-medium text-stone-900 underline">
              Jobs
            </Link>{" "}
            and use “Generate tailored letter”.
          </p>
        </section>
      )}
    </div>
  );
}
