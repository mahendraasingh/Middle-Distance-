import { AUTO_RADII, MIN_PLACES_STOP_RADIUS } from '../lib/constants';
import { haversineMeters, isChainPlace, isVegPlace } from '../lib/geo';
import { fetchJson, isAbortError, ServiceError, sleep } from '../lib/http';
import type { LatLon, Place, PlaceType } from '../types';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

const NOMINATIM_QUERY: Record<PlaceType, string> = {
  cafe: 'cafe',
  restaurant: 'restaurant',
  bar: 'bar',
  mall: 'mall',
  fast_food: 'fast+food',
  park: 'park',
  cinema: 'cinema',
};

const NOMINATIM_MATCHER: Record<PlaceType, (category: string, type: string) => boolean> = {
  cafe: (cat, typ) => cat === 'amenity' && typ === 'cafe',
  restaurant: (cat, typ) => cat === 'amenity' && typ === 'restaurant',
  bar: (cat, typ) => cat === 'amenity' && (typ === 'bar' || typ === 'pub'),
  mall: (cat, typ) => cat === 'shop' && typ === 'mall',
  fast_food: (cat, typ) => cat === 'amenity' && typ === 'fast_food',
  park: (cat, typ) => cat === 'leisure' && typ === 'park',
  cinema: (cat, typ) => cat === 'amenity' && typ === 'cinema',
};

function boundingBox(center: LatLon, radiusM: number) {
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos((center.lat * Math.PI) / 180));
  return {
    west: center.lon - dLon,
    east: center.lon + dLon,
    north: center.lat + dLat,
    south: center.lat - dLat,
  };
}

interface NominatimItem {
  lat?: string;
  lon?: string;
  name?: string;
  category?: string;
  type?: string;
  osm_type?: string;
  osm_id?: number;
  extratags?: Record<string, string | undefined>;
}

function parseNominatim(
  items: NominatimItem[],
  placeType: PlaceType,
  center: LatLon,
  radiusM: number,
): Place[] {
  if (!Array.isArray(items)) return [];
  const places: Place[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    const name = item.name?.trim();
    if (
      !name ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !NOMINATIM_MATCHER[placeType](item.category ?? '', item.type ?? '')
    ) {
      continue;
    }

    const distM = haversineMeters(center, { lat, lon });
    if (distM > radiusM) continue;

    const id = `${item.osm_type ?? 'node'}/${item.osm_id ?? places.length}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const tags = item.extratags ?? {};
    places.push({
      id,
      name,
      lat,
      lon,
      distM,
      chain: isChainPlace(name, tags.brand ?? tags['brand:wikidata']),
      veg: isVegPlace(tags),
    });
  }

  return places.sort((a, b) => a.distM - b.distM);
}

let lastNominatimAt = 0;

async function queryNominatim(
  placeType: PlaceType,
  radiusM: number,
  center: LatLon,
  signal: AbortSignal,
): Promise<Place[]> {
  const wait = lastNominatimAt + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastNominatimAt = Date.now();

  const box = boundingBox(center, radiusM);
  const url = `${NOMINATIM_URL}?q=${NOMINATIM_QUERY[placeType]}&format=jsonv2&bounded=1&limit=40&extratags=1&viewbox=${box.west.toFixed(5)},${box.north.toFixed(5)},${box.east.toFixed(5)},${box.south.toFixed(5)}`;
  const items = await fetchJson<NominatimItem[]>(url, { signal, timeoutMs: 12000 });
  return parseNominatim(items, placeType, center, radiusM);
}

const OVERPASS_FILTERS: Record<PlaceType, string> = {
  cafe: '["amenity"="cafe"]',
  restaurant: '["amenity"="restaurant"]',
  bar: '["amenity"~"^(bar|pub)$"]',
  mall: '["shop"="mall"]',
  fast_food: '["amenity"="fast_food"]',
  park: '["leisure"="park"]',
  cinema: '["amenity"="cinema"]',
};

function buildOverpassQuery(placeType: PlaceType, radiusM: number, center: LatLon): string {
  const filter = OVERPASS_FILTERS[placeType];
  const around = `(around:${radiusM},${center.lat.toFixed(6)},${center.lon.toFixed(6)})`;
  return `[out:json][timeout:25];(node${filter}${around};way${filter}${around};relation${filter}${around};);out center 100;`;
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string | undefined>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
  remark?: string;
}

function parseOverpass(data: OverpassResponse, center: LatLon): Place[] {
  const places: Place[] = [];
  const seen = new Set<string>();

  for (const el of data?.elements ?? []) {
    const rawName = el.tags?.['name:en'] ?? el.tags?.name;
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!rawName || !rawName.trim() || lat === undefined || lon === undefined) continue;

    const name = rawName.trim();
    const dedupeKey = `${name.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const tags = el.tags ?? {};
    places.push({
      id: `${el.type}/${el.id}`,
      name,
      lat,
      lon,
      distM: haversineMeters(center, { lat, lon }),
      chain: isChainPlace(name, tags.brand ?? tags['brand:wikidata']),
      veg: isVegPlace(tags),
    });
  }

  return places.sort((a, b) => a.distM - b.distM);
}

async function queryOverpass(
  endpoint: string,
  placeType: PlaceType,
  radiusM: number,
  center: LatLon,
  signal: AbortSignal,
): Promise<Place[]> {
  const data = await fetchJson<OverpassResponse>(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(buildOverpassQuery(placeType, radiusM, center)),
    signal,
    timeoutMs: 20000,
  });
  if (!Array.isArray(data.elements)) throw new Error('Bad Overpass response');
  if (data.remark && /runtime error|timed out|out of memory/i.test(data.remark)) {
    throw new Error(data.remark);
  }
  return parseOverpass(data, center);
}

interface PlaceServer {
  name: string;
  run: (placeType: PlaceType, radiusM: number, center: LatLon, signal: AbortSignal) => Promise<Place[]>;
}

const PLACE_SERVERS: PlaceServer[] = [
  {
    name: 'overpass-api.de',
    run: (t, r, c, s) => queryOverpass('https://overpass-api.de/api/interpreter', t, r, c, s),
  },
  {
    name: 'nominatim',
    run: queryNominatim,
  },
  {
    name: 'maps.mail.ru',
    run: (t, r, c, s) =>
      queryOverpass('https://maps.mail.ru/osm/tools/overpass/api/interpreter', t, r, c, s),
  },
];

const STAGGER_MS = 1500;
const COOLDOWN_MS = 120000;
const placeCache = new Map<string, Place[]>();
const cooldownUntil = new Map<string, number>();

function activeServers(now = Date.now()): PlaceServer[] {
  const healthy = PLACE_SERVERS.filter((s) => (cooldownUntil.get(s.name) ?? 0) <= now);
  const list = healthy.length ? healthy : PLACE_SERVERS;
  return list.map((s) => ({
    name: s.name,
    run: (t, r, c, sig) =>
      s.run(t, r, c, sig).catch((err) => {
        if (!isAbortError(err)) cooldownUntil.set(s.name, Date.now() + COOLDOWN_MS);
        throw err;
      }),
  }));
}

async function racePlaceServers(
  servers: PlaceServer[],
  placeType: PlaceType,
  radiusM: number,
  center: LatLon,
  signal: AbortSignal,
  staggerMs = STAGGER_MS,
): Promise<Place[]> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort);
  if (signal.aborted) controller.abort();

  const timers: ReturnType<typeof setTimeout>[] = [];
  try {
    return await new Promise<Place[]>((resolve, reject) => {
      let nextIdx = 0;
      let failed = 0;
      let settled = false;

      const finish = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
        }
      };

      const launchNext = () => {
        if (settled || nextIdx >= servers.length) return;
        const srv = servers[nextIdx++];
        timers.push(setTimeout(launchNext, staggerMs));
        srv.run(placeType, radiusM, center, controller.signal).then(
          (places) => finish(() => resolve(places)),
          (err) => {
            if (signal.aborted || (isAbortError(err) && controller.signal.aborted)) {
              finish(() => reject(new DOMException('Aborted', 'AbortError')));
              return;
            }
            failed++;
            if (failed >= servers.length) {
              finish(() => reject(new ServiceError('All place servers failed', 'overpass')));
            } else {
              launchNext();
            }
          },
        );
      };

      launchNext();
    });
  } finally {
    timers.forEach(clearTimeout);
    controller.abort();
    signal.removeEventListener('abort', onAbort);
  }
}

export async function findNearbyPlaces(
  placeType: PlaceType,
  center: LatLon,
  signal: AbortSignal,
  radii = AUTO_RADII,
): Promise<{ places: Place[]; radius: number }> {
  let result = { places: [] as Place[], radius: radii[radii.length - 1] };
  for (const radius of radii) {
    const key = `${placeType}|${radius}|${center.lat.toFixed(5)}|${center.lon.toFixed(5)}`;
    let places = placeCache.get(key);
    if (!places) {
      places = await racePlaceServers(activeServers(), placeType, radius, center, signal);
      placeCache.set(key, places);
    }
    result = { places, radius };
    if (places.length >= MIN_PLACES_STOP_RADIUS) break;
  }
  return result;
}

