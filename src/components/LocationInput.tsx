"use client";

import { useEffect, useRef, useState } from "react";

interface Suggestion {
  label: string;
  source: "catalog" | "place";
}

interface NominatimResult {
  display_name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

/**
 * Location text input with suggestions from two sources, merged:
 *  - locations already seen on stored postings (/api/locations) — so
 *    filtering/sorting matches how places are actually written in the DB
 *  - live place search (OpenStreetMap Nominatim, keyless) for locations
 *    not in the catalog yet, normalised to "City, Country" labels
 * Works controlled (value/onChange, e.g. LocationCard) or as a plain named
 * form field (Jobs page GET form, via `name` + `defaultValue`).
 */
export function LocationInput({
  name,
  value,
  defaultValue,
  onChange,
  placeholder,
  className,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value ?? defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const requestId = useRef(0);

  useEffect(() => {
    if (value !== undefined) setText(value);
  }, [value]);

  useEffect(() => {
    const request = ++requestId.current;
    const query = text.trim();
    const timer = setTimeout(async () => {
      try {
        const catalogPromise = fetch(`/api/locations?q=${encodeURIComponent(query)}`)
          .then((r) => r.json())
          .then((d: { locations?: string[] }) => (d.locations ?? []).map((label) => ({ label, source: "catalog" as const })))
          .catch(() => [] as Suggestion[]);

        const placePromise: Promise<Suggestion[]> =
          query.length >= 2
            ? fetch(
                `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&q=${encodeURIComponent(query)}`,
                { headers: { Accept: "application/json" } },
              )
                .then((r) => r.json())
                .then((results: NominatimResult[]) =>
                  results.flatMap((r) => {
                    const city = r.address?.city || r.address?.town || r.address?.village || r.address?.county;
                    const country = r.address?.country;
                    const label = city && country ? `${city}, ${country}` : r.display_name;
                    return label ? [{ label, source: "place" as const }] : [];
                  }),
                )
                .catch(() => [] as Suggestion[])
            : Promise.resolve([]);

        const [catalog, places] = await Promise.all([catalogPromise, placePromise]);
        if (requestId.current !== request) return;

        const seen = new Set<string>();
        const merged: Suggestion[] = [];
        for (const suggestion of [...catalog, ...places]) {
          const key = suggestion.label.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(suggestion);
        }
        setSuggestions(merged.slice(0, 12));
      } catch {
        // Suggestions are best-effort; plain typing still works.
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [text]);

  function update(next: string) {
    setText(next);
    onChange?.(next);
  }

  function select(label: string) {
    update(label);
    setOpen(false);
  }

  return (
    <div className={`relative ${className ?? ""}`}>
      <input
        name={name}
        value={text}
        onChange={(e) => {
          update(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full min-w-52 overflow-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-stone-300">
          {suggestions.map((s) => (
            <li key={`${s.source}:${s.label}`}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  select(s.label);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm text-stone-800 hover:bg-stone-100"
              >
                <span>{s.label}</span>
                <span className="text-xs text-stone-400">{s.source === "catalog" ? "in catalog" : "place"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
