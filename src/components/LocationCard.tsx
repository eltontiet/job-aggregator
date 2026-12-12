"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LocationInput } from "./LocationInput";

const STORAGE_KEY = "userLocation";

interface StoredLocation {
  label: string;
  source: string;
  lat?: number;
  lon?: number;
}

interface ReverseGeocodeResponse {
  city?: string;
  locality?: string;
  countryName?: string;
}

/**
 * Sets the location used to bias portal job searches (LinkedIn/Indeed/
 * Glassdoor/SerpApi). Sources, in priority order:
 *  1. Browser geolocation (precise; reverse-geocoded to a place name)
 *  2. Manual entry
 *  3. IP-based suggestion (approximate; user must confirm)
 * The label is kept in localStorage (sent with Fetch requests) and mirrored
 * to the server (/api/location) so cron/server-side ingestion can use it too.
 */
export function LocationCard() {
  const router = useRouter();
  const [location, setLocation] = useState<StoredLocation | null>(null);
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ipSuggestion, setIpSuggestion] = useState<string | null>(null);
  const [ipCoords, setIpCoords] = useState<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    let cancelled = false;

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setLocation(JSON.parse(raw) as StoredLocation);
    } catch {
      // Corrupt stored value: ignore and fall through to server/suggestion.
    }

    fetch("/api/location")
      .then((r) => r.json())
      .then((data: { label?: string | null }) => {
        if (cancelled || !data.label) return;
        setLocation((prev) => prev ?? { label: data.label as string, source: "saved" });
      })
      .catch(() => undefined);

    fetch("/api/location/ip")
      .then((r) => r.json())
      .then((data: { located?: boolean; label?: string; lat?: number; lon?: number }) => {
        if (cancelled || !data.located || !data.label) return;
        setIpSuggestion(data.label);
        if (data.lat !== undefined && data.lon !== undefined) {
          setIpCoords({ lat: data.lat, lon: data.lon });
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  async function save(next: StoredLocation) {
    setLocation(next);
    setError(null);
    setIpSuggestion(null);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode): server copy still saved below.
    }
    await fetch("/api/location", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        next.lat !== undefined && next.lon !== undefined
          ? { label: next.label, lat: next.lat, lon: next.lon }
          : { label: next.label },
      ),
    }).catch(() => undefined);
    router.refresh();
  }

  async function clear() {
    setLocation(null);
    setManual("");
    setError(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore.
    }
    await fetch("/api/location", { method: "DELETE" }).catch(() => undefined);
    router.refresh();
  }

  function detectBrowserLocation() {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError("Browser geolocation is not available here — enter your location manually below.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          // Keyless client-side reverse geocoding (BigDataCloud free API).
          const response = await fetch(
            `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
          );
          if (!response.ok) throw new Error(`Reverse geocode failed (${response.status})`);
          const data = (await response.json()) as ReverseGeocodeResponse;
          const label = [data.city || data.locality, data.countryName].filter(Boolean).join(", ");
          if (!label) throw new Error("No place name found for those coordinates");
          await save({ label, source: "browser", lat: latitude, lon: longitude });
        } catch {
          setManual(`${latitude.toFixed(3)}, ${longitude.toFixed(3)}`);
          setError(
            "Detected your coordinates but couldn't resolve a place name — edit the manual location below if needed, then save.",
          );
        } finally {
          setBusy(false);
        }
      },
      (geoError) => {
        setBusy(false);
        setError(
          geoError.code === geoError.PERMISSION_DENIED
            ? "Location permission denied — you can enter your location manually below."
            : "Couldn't get your location — enter it manually below.",
        );
      },
      { timeout: 10000 },
    );
  }

  function submitManual(event: React.FormEvent) {
    event.preventDefault();
    const label = manual.trim();
    if (label) void save({ label, source: "manual" });
  }

  return (
    <section className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Your location</h2>
          <p className="mt-0.5 text-sm text-stone-600">
            {location ? (
              <>
                Searching near <strong>{location.label}</strong>{" "}
                <span className="text-stone-400">({location.source})</span>
              </>
            ) : (
              "Not set — portal searches will run Remote/global. Set a location to fetch jobs near you."
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={detectBrowserLocation}
            disabled={busy}
            className="rounded bg-stone-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
          >
            {busy ? "Detecting…" : "Detect my location"}
          </button>
          {location && (
            <button
              onClick={clear}
              className="rounded border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {ipSuggestion && ipSuggestion !== location?.label && (
        <p className="mt-3 text-sm text-stone-600">
          Your IP address suggests <strong>{ipSuggestion}</strong> (approximate).{" "}
          <button
            onClick={() => void save({ label: ipSuggestion, source: "ip", lat: ipCoords?.lat, lon: ipCoords?.lon })}
            className="font-medium text-stone-900 underline"
          >
            Use this location
          </button>
        </p>
      )}

      <form onSubmit={submitManual} className="mt-3 flex max-w-md items-start gap-2">
        <LocationInput
          value={manual}
          onChange={setManual}
          placeholder="…or type a location, e.g. Berlin, Germany"
          className="w-full"
        />
        <button
          type="submit"
          disabled={!manual.trim()}
          className="shrink-0 rounded border border-stone-900 px-3 py-1.5 text-sm font-medium text-stone-900 transition hover:bg-stone-900 hover:text-white disabled:opacity-40"
        >
          Save
        </button>
      </form>

      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
