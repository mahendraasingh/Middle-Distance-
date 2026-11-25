import type { Filters, LatLon, Place, RankedPlace, TrafficLevel, TravelMode } from '../types';
import {
  CHAIN_KEYWORDS,
  EQUAL_SPREAD_THRESHOLD_MIN,
  FRIEND_COLORS,
  MAX_MATRIX_PLACES,
  MAX_RESULTS,
  TRAFFIC_MULTIPLIERS,
  TWO_WHEELER_TRAFFIC_SHARE,
} from './constants';

export function pickColor(usedColors: string[]): string {
  return (
    FRIEND_COLORS.find((color) => !usedColors.includes(color)) ??
    FRIEND_COLORS[usedColors.length % FRIEND_COLORS.length]
  );
}

export function initialLetter(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const Segmenter = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter) {
    for (const seg of new Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)) {
      return seg.segment.toUpperCase();
    }
  }
  return Array.from(trimmed)[0].toUpperCase();
}

export function centroid(points: LatLon[]): LatLon {
  if (points.length === 0) throw new Error('centroid needs at least one point');
  const sum = points.reduce(
    (acc, pt) => ({ lat: acc.lat + pt.lat, lon: acc.lon + pt.lon }),
    { lat: 0, lon: 0 },
  );
  return { lat: sum.lat / points.length, lon: sum.lon / points.length };
}

export function haversineMeters(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371e3 * Math.asin(Math.sqrt(h));
}

export function nearestPlaces(places: Place[], limit = MAX_MATRIX_PLACES): Place[] {
  return [...places].sort((a, b) => a.distM - b.distM).slice(0, limit);
}

export function scoreTimes(times: number[]) {
  const maxT = Math.max(...times);
  const minT = Math.min(...times);
  const spread = maxT - minT;
  const total = times.reduce((acc, t) => acc + t, 0);
  return { maxT, minT, spread, total, score: maxT + 0.5 * spread };
}

export function rankPlaces(
  places: Place[],
  matrix: (number | null)[][],
  limit = MAX_RESULTS,
): RankedPlace[] {
  const ranked: RankedPlace[] = [];
  places.forEach((place, idx) => {
    const times = matrix.map((row) => row[idx]);
    if (times.length === 0 || times.some((t) => t == null || !Number.isFinite(t))) return;
    const validTimes = times as number[];
    ranked.push({ ...place, times: validTimes, ...scoreTimes(validTimes) });
  });
  ranked.sort((a, b) => a.score - b.score || a.total - b.total || a.distM - b.distM);
  return ranked.slice(0, limit);
}

export function modeTrafficFactor(mode: TravelMode, traffic: TrafficLevel): number {
  if (mode === 'walk') return 1;
  const factor = TRAFFIC_MULTIPLIERS[traffic];
  return mode === 'two' ? 1 + (factor - 1) * TWO_WHEELER_TRAFFIC_SHARE : factor;
}

export function applyTraffic(
  matrix: (number | null)[][],
  modes: TravelMode[],
  traffic: TrafficLevel,
): (number | null)[][] {
  return matrix.map((row, i) => {
    const factor = modeTrafficFactor(modes[i] ?? 'car', traffic);
    return row.map((val) => (val === null ? null : val * factor));
  });
}

function roundToMinute(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

const roundTo5 = (minutes: number) => Math.round(minutes / 5) * 5;

export function timeRangeMinutes(seconds: number): { lo: number; hi: number } {
  const mins = seconds / 60;
  if (mins < 12) {
    const m = roundToMinute(seconds);
    return { lo: m, hi: m };
  }
  const lo = Math.max(5, roundTo5(mins * 0.9));
  const hi = Math.max(lo + 5, roundTo5(mins * 1.15));
  return { lo, hi };
}

export function formatTimeRange(seconds: number): string {
  const { lo, hi } = timeRangeMinutes(seconds);
  return lo === hi ? `${lo} min` : `${lo}–${hi} min`;
}

export function formatHeadline(times: number[]): string {
  const maxT = Math.max(...times);
  const minT = Math.min(...times);
  if ((maxT - minT) / 60 <= EQUAL_SPREAD_THRESHOLD_MIN) {
    const avg = times.reduce((acc, t) => acc + t, 0) / times.length;
    return `Everyone gets there in about ${formatTimeRange(avg)}.`;
  }
  return `Fairest option: the farthest friend is ${formatTimeRange(maxT)} away.`;
}

export function isChainPlace(name: string, brand?: string): boolean {
  if (brand && brand.trim()) return true;
  const lower = name.toLowerCase();
  return CHAIN_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isVegPlace(tags: Record<string, string | undefined>): boolean {
  const diet = (tags['diet:vegetarian'] ?? '').toLowerCase();
  if (diet === 'yes' || diet === 'only') return true;
  return /(^|;)\s*vegetarian\s*(;|$)/i.test(tags.cuisine ?? '');
}

export function filterAndSortPlaces(
  places: RankedPlace[],
  filters: Filters,
  limit = MAX_RESULTS,
): RankedPlace[] {
  let result = places.filter(
    (p) =>
      !(
        (filters.hideChains && p.chain) ||
        (filters.vegOnly && !p.veg) ||
        (filters.maxMin > 0 && timeRangeMinutes(p.maxT).hi > filters.maxMin)
      ),
  );
  if (filters.sort === 'total') {
    result = [...result].sort((a, b) => a.total - b.total || a.score - b.score);
  } else if (filters.sort === 'near') {
    result = [...result].sort((a, b) => a.distM - b.distM || a.score - b.score);
  }
  return result.slice(0, limit);
}

export function formatDistance(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters / 10) * 10} m from the midpoint`
    : `${(meters / 1000).toFixed(1)} km from the midpoint`;
}

