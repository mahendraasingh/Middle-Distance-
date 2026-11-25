export interface LatLon {
  lat: number;
  lon: number;
}

export type PlaceType =
  | 'cafe'
  | 'restaurant'
  | 'bar'
  | 'mall'
  | 'fast_food'
  | 'park'
  | 'cinema';
export type TravelMode = 'car' | 'two' | 'walk';
export type TrafficLevel = 'empty' | 'normal' | 'busy' | 'peak';
export type SearchArea = 'auto' | '1000' | '3000' | '5000';
export type SortBy = 'fair' | 'total' | 'near';

export interface Filters {
  sort: SortBy;
  maxMin: number;
  hideChains: boolean;
  vegOnly: boolean;
}

export interface Friend extends LatLon {
  id: string;
  name: string;
  label: string;
  color: string;
  mode: TravelMode;
}

export interface Place extends LatLon {
  id: string;
  name: string;
  distM: number;
  chain: boolean;
  veg: boolean;
}

export interface RankedPlace extends Place {
  times: number[];
  maxT: number;
  minT: number;
  spread: number;
  total: number;
  score: number;
}

export interface GeocodeSuggestion extends LatLon {
  id: string;
  label: string;
  detail: string;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'error';
  action?: ToastAction;
}

export interface ShareFriend {
  n: string;
  lat: number;
  lon: number;
  label: string;
  m: TravelMode;
}

export interface SharePayload {
  v: 1;
  type: PlaceType;
  friends: ShareFriend[];
  t: TrafficLevel;
}

