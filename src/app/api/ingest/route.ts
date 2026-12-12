import { NextResponse } from "next/server";
import { getCurrentUser, unauthorized } from "@/lib/auth";
import { runIngestion } from "@/lib/ingest";

export const dynamic = "force-dynamic";
// Ingestion hits external APIs and writes many rows; give it room.
export const maxDuration = 300;

/** POST /api/ingest                  -> ingest from all sources
 *  POST /api/ingest {source}         -> ingest from one source
 *  POST /api/ingest {location}       -> bias portal searches to a location
 *                                       (falls back to the caller's saved location) */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  let source: string | undefined;
  let location: string | undefined;
  try {
    const body = (await request.json()) as { source?: string; location?: string };
    source = body.source;
    location = body.location;
  } catch {
    // Empty body is fine: ingest everything.
  }

  const results = await runIngestion(source, location, user.id);
  const ok = results.every((r) => r.ok);
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 207 });
}
