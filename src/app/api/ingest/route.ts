import { NextResponse } from "next/server";
import { runIngestion } from "@/lib/ingest";

export const dynamic = "force-dynamic";
// Ingestion hits external APIs and writes many rows; give it room.
export const maxDuration = 300;

/** POST /api/ingest            -> ingest from all sources
 *  POST /api/ingest {source}   -> ingest from one source ("remoteok" | "arbeitnow") */
export async function POST(request: Request) {
  let source: string | undefined;
  try {
    const body = (await request.json()) as { source?: string };
    source = body.source;
  } catch {
    // Empty body is fine: ingest everything.
  }

  const results = await runIngestion(source);
  const ok = results.every((r) => r.ok);
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 207 });
}
