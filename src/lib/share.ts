import type { Friend, PlaceType, ShareFriend, SharePayload, TrafficLevel } from '../types';
import { MAX_FRIENDS, PLACE_TYPES, TRAFFIC_LEVELS, TRAVEL_MODES } from './constants';

const MAX_NAME_LEN = 40;
const MAX_LABEL_LEN = 80;

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const roundCoord = (n: number) => Math.round(n * 1e5) / 1e5;

export function encodeShareHash(
  placeType: PlaceType,
  friends: Friend[],
  traffic: TrafficLevel = 'normal',
): string {
  const payload: SharePayload = {
    v: 1,
    type: placeType,
    t: traffic,
    friends: friends.map((f) => ({
      n: f.name.slice(0, MAX_NAME_LEN),
      lat: roundCoord(f.lat),
      lon: roundCoord(f.lon),
      label: f.label.slice(0, MAX_LABEL_LEN),
      m: f.mode ?? 'car',
    })),
  };
  return '#d=' + toBase64Url(JSON.stringify(payload));
}

export function decodeShareHash(hash: string): SharePayload | null {
  try {
    const match = /^#?d=([A-Za-z0-9_-]+)$/.exec(hash.trim());
    if (!match) return null;
    const raw = JSON.parse(fromBase64Url(match[1])) as Partial<SharePayload>;
    if (!raw || typeof raw !== 'object') return null;
    if (
      raw.v !== 1 ||
      typeof raw.type !== 'string' ||
      !PLACE_TYPES.includes(raw.type as PlaceType) ||
      !Array.isArray(raw.friends) ||
      raw.friends.length < 1 ||
      raw.friends.length > MAX_FRIENDS
    ) {
      return null;
    }

    const friends: ShareFriend[] = [];
    for (const item of raw.friends) {
      if (!item || typeof item !== 'object') return null;
      const { n, lat, lon, label, m } = item as Partial<ShareFriend>;
      if (
        typeof n !== 'string' ||
        !n.trim() ||
        typeof lat !== 'number' ||
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        typeof lon !== 'number' ||
        !Number.isFinite(lon) ||
        lon < -180 ||
        lon > 180
      ) {
        return null;
      }
      friends.push({
        n: n.slice(0, MAX_NAME_LEN),
        lat,
        lon,
        label: typeof label === 'string' ? label.slice(0, MAX_LABEL_LEN) : '',
        m: TRAVEL_MODES.includes(m as ShareFriend['m']) ? (m as ShareFriend['m']) : 'car',
      });
    }

    const traffic = TRAFFIC_LEVELS.includes(raw.t as TrafficLevel)
      ? (raw.t as TrafficLevel)
      : 'normal';

    return {
      v: 1,
      type: raw.type as PlaceType,
      friends,
      t: traffic,
    };
  } catch {
    return null;
  }
}

