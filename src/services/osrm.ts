import { fetchJson, isAbortError, ServiceError, sleep } from '../lib/http';
import type { LatLon } from '../types';

const OSRM_BASES = {
  road: 'https://router.project-osrm.org',
  foot: 'https://routing.openstreetmap.de/routed-foot',
} as const;

type OsrmProfile = keyof typeof OSRM_BASES;

const THROTTLE_MS = 250;
const formatCoord = (pt: LatLon) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`;

interface OsrmTableResponse {
  code?: string;
  durations?: unknown[][];
}

interface OsrmRouteResponse {
  code?: string;
  routes?: { geometry?: { coordinates?: [number, number][] } }[];
}

function parseTable(
  data: OsrmTableResponse,
  sourceCount: number,
  destCount: number,
): (number | null)[][] {
  if (!data || data.code !== 'Ok' || !Array.isArray(data.durations)) {
    throw new Error('Bad OSRM table response');
  }
  if (data.durations.length !== sourceCount) {
    throw new Error('OSRM table has the wrong shape');
  }
  return data.durations.map((row) => {
    if (!Array.isArray(row) || row.length !== destCount) {
      throw new Error('OSRM table has the wrong shape');
    }
    return row.map((val) => (typeof val === 'number' && Number.isFinite(val) ? val : null));
  });
}

function parseRoute(data: OsrmRouteResponse): [number, number][] {
  if (!data || data.code !== 'Ok') throw new Error('Bad OSRM route response');
  const coords = data.routes?.[0]?.geometry?.coordinates;
  if (!coords || coords.length < 2) throw new Error('OSRM route has no geometry');
  return coords;
}

let queueTail: Promise<unknown> = Promise.resolve();
let lastCallAt = 0;

function enqueueOsrm<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueTail.then(async () => {
    const wait = lastCallAt + THROTTLE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return fn();
  });
  queueTail = next.catch(() => {});
  return next;
}

async function fetchOsrmWithRetry<T>(url: string, signal?: AbortSignal): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(1100);
    try {
      return await enqueueOsrm(() => fetchJson<T>(url, { signal, timeoutMs: 15000 }));
    } catch (err) {
      if (isAbortError(err)) throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

const matrixCache = new Map<string, (number | null)[][]>();
const routeCache = new Map<string, [number, number][]>();

export async function fetchTravelMatrix(
  sources: LatLon[],
  destinations: LatLon[],
  signal: AbortSignal,
  profile: OsrmProfile = 'road',
): Promise<(number | null)[][]> {
  const allPoints = [...sources, ...destinations];
  const srcIdx = sources.map((_, i) => i).join(';');
  const dstIdx = destinations.map((_, i) => i + sources.length).join(';');
  const url = `${OSRM_BASES[profile]}/table/v1/driving/${allPoints.map(formatCoord).join(';')}?sources=${srcIdx}&destinations=${dstIdx}&annotations=duration`;

  const cached = matrixCache.get(url);
  if (cached) return cached;

  try {
    const data = await fetchOsrmWithRetry<OsrmTableResponse>(url, signal);
    const parsed = parseTable(data, sources.length, destinations.length);
    matrixCache.set(url, parsed);
    return parsed;
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ServiceError('Travel times failed', 'osrm');
  }
}

export async function fetchRouteGeometry(
  from: LatLon,
  to: LatLon,
  signal: AbortSignal,
  profile: OsrmProfile = 'road',
): Promise<[number, number][]> {
  const url = `${OSRM_BASES[profile]}/route/v1/driving/${formatCoord(from)};${formatCoord(to)}?overview=full&geometries=geojson`;

  const cached = routeCache.get(url);
  if (cached) return cached;

  try {
    const data = await fetchOsrmWithRetry<OsrmRouteResponse>(url, signal);
    const coords = parseRoute(data);
    routeCache.set(url, coords);
    return coords;
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ServiceError('Route failed', 'osrm');
  }
}

