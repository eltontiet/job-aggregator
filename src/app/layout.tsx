import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { LogoutButton } from "@/components/LogoutButton";
import "./globals.css";

export const metadata: Metadata = {
  title: "Job Aggregator",
  description: "Aggregated job postings matched against your resume, with application tracking.",
};

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/jobs", label: "Jobs" },
  { href: "/resume", label: "Resume" },
  { href: "/cover-letters", label: "Cover Letters" },
  { href: "/applications", label: "Applications" },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-100 text-stone-900 antialiased">
        <header className="bg-stone-900 text-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Job Aggregator
            </Link>
            <div className="flex items-center gap-2">
              <nav className="flex gap-1 text-sm">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="rounded px-3 py-1.5 text-stone-300 transition hover:bg-stone-800 hover:text-white"
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>
              {user && (
                <>
                  <span className="hidden text-sm text-stone-400 md:inline">{user.email}</span>
                  <LogoutButton />
                </>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-stone-500">
          Personal job search tool. Postings belong to their original sources; always verify on the employer&apos;s site before applying.
        </footer>
      </body>
    </html>
  );
}
