/**
 * Derive an ISO country code from a free-text location label such as
 * "Toronto, Canada", "Berlin, Germany", "Austin, TX" or "Mountain View,
 * United States". Used to pick the right market for portal searches
 * (e.g. JSearch's `country` parameter) from the user's saved location
 * instead of a static configuration value.
 *
 * Resolution order per comma-separated segment (checked last segment first,
 * since country/region usually comes last):
 *  1. English region names via Intl.DisplayNames (e.g. "germany" -> de)
 *  2. Hand aliases ("usa" -> us, "uk" -> gb, "deutschland" -> de, ...)
 *  3. Canadian province names/abBREviations -> ca
 *  4. US state names/abbreviations -> us
 * A bare 2-letter segment that is a known region code also matches.
 */

const ALIASES: Record<string, string> = {
  usa: "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  deutschland: "DE",
  holland: "NL",
  "the netherlands": "NL",
  "south korea": "KR",
  "czech republic": "CZ",
  "russia": "RU",
};

const PROVINCES: Record<string, string> = {
  ab: "CA", alberta: "CA",
  bc: "CA", "british columbia": "CA",
  mb: "CA", manitoba: "CA",
  nb: "CA", "new brunswick": "CA",
  nl: "CA", "newfoundland and labrador": "CA", newfoundland: "CA", labrador: "CA",
  ns: "CA", "nova scotia": "CA",
  nt: "CA", "northwest territories": "CA",
  nu: "CA", nunavut: "CA",
  on: "CA", ontario: "CA",
  pe: "CA", "prince edward island": "CA",
  qc: "CA", quebec: "CA", "québec": "CA",
  sk: "CA", saskatchewan: "CA",
  yt: "CA", yukon: "CA",
};

const US_STATES: Record<string, string> = {};
for (const pair of [
  "AL Alabama", "AK Alaska", "AZ Arizona", "AR Arkansas", "CA California",
  "CO Colorado", "CT Connecticut", "DE Delaware", "FL Florida", "GA Georgia",
  "HI Hawaii", "ID Idaho", "IL Illinois", "IN Indiana", "IA Iowa",
  "KS Kansas", "KY Kentucky", "LA Louisiana", "ME Maine", "MD Maryland",
  "MA Massachusetts", "MI Michigan", "MN Minnesota", "MS Mississippi",
  "MO Missouri", "MT Montana", "NE Nebraska", "NV Nevada", "NH New Hampshire",
  "NJ New Jersey", "NM New Mexico", "NY New York", "NC North Carolina",
  "ND North Dakota", "OH Ohio", "OK Oklahoma", "OR Oregon", "PA Pennsylvania",
  "RI Rhode Island", "SC South Carolina", "SD South Dakota", "TN Tennessee",
  "TX Texas", "UT Utah", "VT Vermont", "VA Virginia", "WA Washington",
  "WV West Virginia", "WI Wisconsin", "WY Wyoming", "DC District of Columbia",
]) {
  const [abbr, ...rest] = pair.split(" ");
  US_STATES[abbr.toLowerCase()] = "US";
  US_STATES[rest.join(" ").toLowerCase()] = "US";
}

/** Intl.supportedValuesOf("region") isn't in this project's TS lib types yet. */
function regionCodes(): string[] {
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    return fn ? fn("region") : [];
  } catch {
    return [];
  }
}

let regionNameToCode: Map<string, string> | null = null;

function getRegionNameMap(): Map<string, string> {
  if (regionNameToCode) return regionNameToCode;
  regionNameToCode = new Map();
  try {
    const display = new Intl.DisplayNames(["en"], { type: "region" });
    for (const code of regionCodes()) {
      const name = display.of(code)?.toLowerCase();
      if (name) regionNameToCode.set(name, code);
    }
  } catch {
    // Intl region data unavailable: aliases/provinces/states still apply.
  }
  return regionNameToCode;
}

function normalizeSegment(segment: string): string {
  return segment.toLowerCase().replace(/[^a-zà-ÿ\s'-]/g, "").trim().replace(/\s+/g, " ");
}

export function countryFromLocation(label?: string | null): string | undefined {
  if (!label?.trim()) return undefined;

  const segments = label.split(/[,/|]/).map(normalizeSegment).filter(Boolean);
  const regionMap = getRegionNameMap();

  for (let i = segments.length - 1; i >= 0; i--) {
    const segment = segments[i];
    const code =
      ALIASES[segment] ??
      PROVINCES[segment] ??
      US_STATES[segment] ??
      regionMap.get(segment) ??
      (segment.length === 2 && regionMapHasCode(segment.toUpperCase()) ? segment.toUpperCase() : undefined);
    if (code) return code.toLowerCase();
  }
  return undefined;
}

function regionMapHasCode(code: string): boolean {
  return regionCodes().includes(code);
}
