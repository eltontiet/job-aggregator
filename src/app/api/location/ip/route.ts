import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("0.")) return true;
  const parts = ip.split(".").map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

interface IpApiResponse {
  city?: string;
  region?: string;
  country_name?: string;
  country_code?: string;
  latitude?: number;
  longitude?: number;
  error?: boolean;
}

/**
 * Best-effort location suggestion from the visitor's IP (ipapi.co, no key).
 * Behind a reverse proxy the real IP arrives via X-Forwarded-For /
 * CF-Connecting-IP; direct localhost/LAN requests can't be located.
 * This is only ever a *suggestion* the user confirms — never trusted silently.
 */
export async function GET(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip =
    forwarded ||
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    undefined;

  if (!ip || isPrivateIp(ip)) {
    return NextResponse.json({ located: false, reason: "private-or-missing-ip" });
  }

  try {
    const response = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
      next: { revalidate: 0 },
    });
    if (!response.ok) return NextResponse.json({ located: false, reason: "lookup-failed" });

    const data = (await response.json()) as IpApiResponse;
    if (data.error || !data.city || !data.country_name) {
      return NextResponse.json({ located: false, reason: "not-found" });
    }

    return NextResponse.json({
      located: true,
      label: `${data.city}, ${data.country_name}`,
      city: data.city,
      region: data.region,
      country: data.country_name,
      countryCode: data.country_code,
      lat: data.latitude,
      lon: data.longitude,
    });
  } catch {
    return NextResponse.json({ located: false, reason: "lookup-failed" });
  }
}
