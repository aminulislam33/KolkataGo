export interface GeocodedPlace {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  category?: string;
}

// Covers Greater Kolkata, Howrah, Bagnan, Barrackpore, Barasat, Baruipur, Amtala & New Town.
const KOLKATA_BBOX = '87.92,22.30,88.60,22.82';
const KOLKATA_LAT = 22.5726;
const KOLKATA_LNG = 88.3639;

/**
 * Supports pasting raw coordinates like "22.5453, 88.3432" directly.
 */
export function parseRawCoordinates(input: string): GeocodedPlace | null {
  const m = input.trim().match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  if (lat < 22.2 || lat > 22.9 || lng < 87.85 || lng > 88.7) return null;
  return {
    id: `coord_${lat.toFixed(5)}_${lng.toFixed(5)}`,
    name: `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    subtitle: 'Exact coordinates',
    lat,
    lng,
    category: 'coordinates',
  };
}

/**
 * Free, zero-API-key OpenStreetMap place/address search via Komoot Photon,
 * strictly biased and bounded to Greater Kolkata & Howrah.
 */
export async function searchKolkataPlaces(
  query: string,
  limit = 5,
  signal?: AbortSignal
): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const rawCoord = parseRawCoordinates(trimmed);
  if (rawCoord) return [rawCoord];

  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}` +
    `&lat=${KOLKATA_LAT}&lon=${KOLKATA_LNG}&bbox=${KOLKATA_BBOX}&limit=${limit * 2}&lang=en`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          osm_id?: number;
          name?: string;
          street?: string;
          locality?: string;
          district?: string;
          city?: string;
          state?: string;
          postcode?: string;
          osm_value?: string;
        };
      }>;
    };

    const results: GeocodedPlace[] = [];
    for (const f of data.features || []) {
      const coords = f.geometry?.coordinates;
      const p = f.properties;
      if (!coords || !p) continue;
      const [lng, lat] = coords;
      const name = p.name || p.street || p.locality || '';
      if (!name) continue;

      // Deduplicate near-identical POI entries within ~80m.
      const dup = results.some(
        (r) =>
          r.name.toLowerCase() === name.toLowerCase() &&
          Math.abs(r.lat - lat) < 0.0008 &&
          Math.abs(r.lng - lng) < 0.0008
      );
      if (dup) continue;

      const subParts = [p.street, p.locality, p.district, p.city].filter(
        (v, idx, arr) =>
          Boolean(v) &&
          v!.toLowerCase() !== name.toLowerCase() &&
          arr.indexOf(v) === idx
      );

      results.push({
        id: `osm_${p.osm_id ?? `${lat}_${lng}`}`,
        name,
        subtitle: subParts.slice(0, 3).join(', ') || 'Kolkata Region',
        lat,
        lng,
        category: p.osm_value,
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return [];
  }
}
