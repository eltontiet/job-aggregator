import { prisma } from "./db";

export interface LatLon {
  lat: number;
  lon: number;
}

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function normalizeLocationKey(label: string): string {
  return label.toLowerCase().replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
}

/** Labels that don't name a place ("Remote", "Worldwide", ...) aren't geocodable. */
export function isGeocodableLabel(label?: string | null): boolean {
  if (!label?.trim()) return false;
  const cleaned = label
    .toLowerCase()
    .replace(/\b(remote|worldwide|anywhere|hybrid|on-?site|onsite)\b/g, " ")
    .replace(/[^a-zà-ÿ\s'-]/g, " ")
    .trim();
  return cleaned.length >= 2;
}

interface NominatimResult {
  lat?: string;
  lon?: string;
}

/**
 * Geocode via Nominatim (OpenStreetMap). NOTE: Photon (photon.komoot.io)
 * times out from our Docker network (verified 2026-12-12) while Nominatim
 * answers fine, so Nominatim is the primary geocoder. Its usage policy
 * allows max 1 req/s — callers must pace external fetches (cache hits are
 * free). Returns { coords, definitive }: definitive=false means transient
 * failure (timeout/5xx) and must NOT be cached.
 */
async function fetchNominatim(label: string): Promise<{ coords: LatLon | null; definitive: boolean }> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(label)}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "job-aggregator/0.1 (+personal job search)" },
    next: { revalidate: 0 },
  }).catch(() => null);
  if (!response || !response.ok) return { coords: null, definitive: false };

  const results = (await response.json().catch(() => null)) as NominatimResult[] | null;
  if (!results) return { coords: null, definitive: false };
  const first = results[0];
  if (!first?.lat || !first?.lon) return { coords: null, definitive: true };
  const lat = parseFloat(first.lat);
  const lon = parseFloat(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { coords: null, definitive: true };
  return { coords: { lat, lon }, definitive: true };
}

async function geocodeWithSource(label: string): Promise<{ coords: LatLon | null; fromCache: boolean }> {
  if (!isGeocodableLabel(label)) return { coords: null, fromCache: true };
  const key = normalizeLocationKey(label);

  const cached = await prisma.geocodedLocation.findUnique({ where: { key } });
  if (cached) return { coords: cached.found ? { lat: cached.latitude, lon: cached.longitude } : null, fromCache: true };

  const { coords, definitive } = await fetchNominatim(label);
  if (definitive) {
    await prisma.geocodedLocation.upsert({
      where: { key },
      update: { latitude: coords?.lat ?? 0, longitude: coords?.lon ?? 0, found: coords !== null },
      create: { key, label, latitude: coords?.lat ?? 0, longitude: coords?.lon ?? 0, found: coords !== null },
    });
  }
  return { coords, fromCache: false };
}

/** Geocode a location label (cached). Transient failures return null uncached. */
export async function geocodeLocation(label: string): Promise<LatLon | null> {
  return (await geocodeWithSource(label)).coords;
}

type JobWithCoords = {
  id: string;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

/**
 * Fill missing coordinates on the given job rows/objects. Resolution order
 * per distinct label: another DB row with the same label that already has
 * coordinates -> geocode cache -> Nominatim (paced at 1 req/s). Results are
 * persisted back to all rows sharing the label.
 */
export async function ensureJobCoords<T extends JobWithCoords>(jobs: T[]): Promise<void> {
  const missingByLabel = new Map<string, T[]>();
  for (const job of jobs) {
    if (job.latitude != null && job.longitude != null) continue;
    if (!isGeocodableLabel(job.location)) continue;
    const key = normalizeLocationKey(job.location!);
    const group = missingByLabel.get(key) ?? [];
    group.push(job);
    missingByLabel.set(key, group);
  }
  if (missingByLabel.size === 0) return;

  for (const group of missingByLabel.values()) {
    const label = group[0].location!;
    let coords: LatLon | null = null;

    const donor = await prisma.job.findFirst({
      where: { location: label, latitude: { not: null }, longitude: { not: null } },
      select: { latitude: true, longitude: true },
    });
    if (donor?.latitude != null && donor?.longitude != null) {
      coords = { lat: donor.latitude, lon: donor.longitude };
    } else {
      const result = await geocodeWithSource(label).catch(() => ({ coords: null, fromCache: true }));
      coords = result.coords;
      if (!result.fromCache) {
        // Nominatim usage policy: at most 1 external request per second.
        await new Promise((resolve) => setTimeout(resolve, 1100));
      }
    }
    if (!coords) continue;

    for (const job of group) {
      job.latitude = coords.lat;
      job.longitude = coords.lon;
    }
    await prisma.job.updateMany({
      where: { location: label, latitude: null },
      data: { latitude: coords.lat, longitude: coords.lon },
    });
  }
}

/**
 * Resolve the distance centre for a user: coordinates saved on their
 * profile (from browser geolocation), else geocode their saved label.
 */
export async function resolveUserCenter(userId: string): Promise<(LatLon & { label: string }) | null> {
  const profile = await prisma.searchProfile.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { locations: true, latitude: true, longitude: true },
  });
  if (!profile) return null;
  const label = profile.locations[0] ?? "";
  if (profile.latitude != null && profile.longitude != null) {
    return { lat: profile.latitude, lon: profile.longitude, label };
  }
  if (!label) return null;
  const coords = await geocodeLocation(label).catch(() => null);
  if (!coords) return null;
  await prisma.searchProfile.updateMany({
    where: { userId, latitude: null },
    data: { latitude: coords.lat, longitude: coords.lon },
  });
  return { ...coords, label };
}

export function distanceForJob(center: LatLon, job: { latitude?: number | null; longitude?: number | null }): number | null {
  if (job.latitude == null || job.longitude == null) return null;
  return haversineKm(center, { lat: job.latitude, lon: job.longitude });
}
