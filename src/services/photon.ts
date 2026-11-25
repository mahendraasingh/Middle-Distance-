import { fetchJson, isAbortError, ServiceError } from '../lib/http';
import type { GeocodeSuggestion, LatLon } from '../types';

const PHOTON_BASE = 'https://photon.komoot.io';

interface PhotonFeature {
  geometry?: { coordinates?: number[] };
  properties?: Record<string, unknown>;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

function parsePhotonFeatures(data: PhotonResponse): GeocodeSuggestion[] {
  const results: GeocodeSuggestion[] = [];
  const seen = new Set<string>();

  for (const feature of data?.features ?? []) {
    const coords = feature.geometry?.coordinates;
    const props = feature.properties ?? {};
    if (!coords || coords.length < 2 || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) {
      continue;
    }

    const street =
      props.street && props.housenumber
        ? `${props.housenumber} ${props.street}`
        : props.street;
    const label = String(
      props.name ?? street ?? props.district ?? props.locality ?? props.city ?? '',
    ).trim();
    if (!label) continue;

    const detailParts = [props.district ?? props.locality, props.city, props.state].filter(
      (v): v is string => typeof v === 'string' && v.length > 0 && v !== label,
    );
    const detail = [...new Set(detailParts)].join(', ');
    const key = `${label}|${detail}`;
    if (seen.has(key)) continue;

    seen.add(key);
    results.push({
      id: `${props.osm_type ?? ''}${props.osm_id ?? results.length}`,
      label,
      detail,
      lat: coords[1],
      lon: coords[0],
    });
  }

  return results;
}

const searchCache = new Map<string, GeocodeSuggestion[]>();

export async function searchPlaces(
  query: string,
  bias: LatLon,
  signal?: AbortSignal,
): Promise<GeocodeSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const key = `${trimmed.toLowerCase()}|${bias.lat.toFixed(2)}|${bias.lon.toFixed(2)}`;
  const cached = searchCache.get(key);
  if (cached) return cached;

  const url = `${PHOTON_BASE}/api/?q=${encodeURIComponent(trimmed)}&limit=5&lat=${bias.lat.toFixed(4)}&lon=${bias.lon.toFixed(4)}`;
  try {
    const data = await fetchJson<PhotonResponse>(url, { signal, timeoutMs: 8000 });
    const parsed = parsePhotonFeatures(data);
    searchCache.set(key, parsed);
    return parsed;
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ServiceError('Place search failed', 'photon');
  }
}

export async function reverseGeocode(point: LatLon): Promise<string> {
  try {
    const url = `${PHOTON_BASE}/reverse?lat=${point.lat.toFixed(5)}&lon=${point.lon.toFixed(5)}&limit=1`;
    const data = await fetchJson<PhotonResponse>(url, { timeoutMs: 6000 });
    const props = data?.features?.[0]?.properties ?? {};
    const name = props.district ?? props.locality ?? props.name ?? props.street ?? props.city;
    return name ? String(name) : 'Dropped pin';
  } catch {
    return 'Dropped pin';
  }
}

