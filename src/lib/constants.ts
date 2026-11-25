import type { Filters, LatLon, PlaceType, SearchArea, SortBy, TrafficLevel, TravelMode } from '../types';

export const FRIEND_COLORS = [
  '#FF6B6B',
  '#4DABF7',
  '#51CF66',
  '#FCC419',
  '#CC5DE8',
  '#FF922B',
  '#22B8CF',
  '#F06595',
] as const;

export const MAX_FRIENDS = FRIEND_COLORS.length;

export const PLACE_TYPES: PlaceType[] = [
  'cafe',
  'restaurant',
  'bar',
  'mall',
  'fast_food',
  'park',
  'cinema',
];
export const TRAVEL_MODES: TravelMode[] = ['car', 'two', 'walk'];
export const TRAFFIC_LEVELS: TrafficLevel[] = ['empty', 'normal', 'busy', 'peak'];
export const SEARCH_AREAS: SearchArea[] = ['auto', '1000', '3000', '5000'];

export const DEFAULT_FILTERS: Filters = {
  sort: 'fair',
  maxMin: 0,
  hideChains: false,
  vegOnly: false,
};

export const TRAFFIC_MULTIPLIERS: Record<TrafficLevel, number> = {
  empty: 1.2,
  normal: 2,
  busy: 2.6,
  peak: 3.2,
};

export const TWO_WHEELER_TRAFFIC_SHARE = 0.6;
export const MAX_RESULTS = 5;
export const MAX_MATRIX_PLACES = 25;
export const AUTO_RADII = [1500, 3000, 5000];
export const MIN_PLACES_STOP_RADIUS = 8;
export const EQUAL_SPREAD_THRESHOLD_MIN = 10;

export const PLACE_TYPE_OPTIONS: { id: PlaceType; icon: string; label: string }[] = [
  { id: 'cafe', icon: '☕', label: 'Café' },
  { id: 'restaurant', icon: '🍽', label: 'Restaurant' },
  { id: 'bar', icon: '🍺', label: 'Bar' },
  { id: 'mall', icon: '🛍', label: 'Mall' },
  { id: 'fast_food', icon: '🍔', label: 'Fast Food' },
  { id: 'park', icon: '🌳', label: 'Park' },
  { id: 'cinema', icon: '🎬', label: 'Movie' },
];

export const PLACE_TYPE_NOUNS: Record<PlaceType, string> = {
  cafe: 'café',
  restaurant: 'restaurant',
  bar: 'bar',
  mall: 'mall',
  fast_food: 'fast food spot',
  park: 'park',
  cinema: 'movie theatre',
};

export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = {
  car: 'Car or cab',
  two: 'Bike or scooter',
  walk: 'Walking',
};

export const TRAVEL_MODE_ICONS: Record<TravelMode, string> = {
  car: '🚗',
  two: '🛵',
  walk: '🚶',
};

export const SEARCH_AREA_LABELS: Record<SearchArea, string> = {
  auto: 'Auto',
  '1000': '1 km',
  '3000': '3 km',
  '5000': '5 km',
};

export const TRAFFIC_LABELS: Record<TrafficLevel, string> = {
  empty: 'Empty roads',
  normal: 'Normal',
  busy: 'Busy',
  peak: 'Peak hour',
};

export const TRAFFIC_NOTES: Record<TrafficLevel, string> = {
  empty: 'Late night or early morning.',
  normal: 'A regular day in the city.',
  busy: 'Evening rush is starting.',
  peak: 'Weekday 9–11 am or 6–9 pm.',
};

export const SORT_OPTIONS: { id: SortBy; label: string }[] = [
  { id: 'fair', label: 'Fairest' },
  { id: 'total', label: 'Least total travel' },
  { id: 'near', label: 'Closest to the middle' },
];

export const MAX_TRIP_OPTIONS = [0, 20, 30, 45, 60, 90];

export const DEFAULT_CENTER: LatLon = { lat: 12.9716, lon: 77.5946 };

export const CHAIN_KEYWORDS = [
  'starbucks',
  'cafe coffee day',
  'café coffee day',
  'ccd',
  'third wave',
  'blue tokai',
  'chai point',
  'chaayos',
  'costa',
  'tim hortons',
  'dunkin',
  'barista',
  'mcdonald',
  'kfc',
  'domino',
  'pizza hut',
  'subway',
  'burger king',
  'haldiram',
  'barbeque nation',
  'theobroma',
  'wow! momo',
  'wow momo',
  'faasos',
  'behrouz',
  'social',
  'hard rock',
  'taco bell',
  'krispy kreme',
  'baskin',
  'naturals',
  'chai sutta bar',
  'tea villa',
  'mad over donuts',
  'a2b',
  'adyar ananda bhavan',
  'saravana bhavan',
  'sagar ratna',
  'bikanervala',
  'wendy',
  'lavonne',
  'smoke house deli',
];

