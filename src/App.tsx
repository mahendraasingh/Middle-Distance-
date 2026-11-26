import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FriendsCard } from './components/FriendsCard';
import { MapView, type MapViewHandle } from './components/MapView';
import { ResultsPanel } from './components/ResultsPanel';
import { Toast } from './components/Toast';
import {
  AUTO_RADII,
  DEFAULT_CENTER,
  DEFAULT_FILTERS,
  MAX_FRIENDS,
  TRAVEL_MODES,
} from './lib/constants';
import {
  applyTraffic,
  centroid,
  filterAndSortPlaces,
  nearestPlaces,
  pickColor,
  rankPlaces,
} from './lib/geo';
import { isAbortError } from './lib/http';
import { decodeShareHash, encodeShareHash } from './lib/share';
import { getCurrentLocation } from './services/geolocation';
import { fetchRouteGeometry, fetchTravelMatrix } from './services/osrm';
import { findNearbyPlaces } from './services/overpass';
import { reverseGeocode } from './services/photon';
import type {
  Filters,
  Friend,
  LatLon,
  Place,
  PlaceType,
  SearchArea,
  ToastAction,
  ToastMessage,
  TrafficLevel,
} from './types';

class NoPlacesError extends Error { }

const SERVER_BUSY_MSG = 'The map server is busy. Try again in a few seconds.';
const NO_PLACES_MSG =
  'No places found nearby. Try another place type, or move a friend closer.';

const USER_ZOOM = 12.5;

const hasShareHash = () => location.hash.startsWith('#d=');

async function computeMatrix(
  friends: Friend[],
  places: Place[],
  signal: AbortSignal,
): Promise<(number | null)[][]> {
  const result: (number | null)[][] = friends.map(() => []);
  const roadFriends = friends
    .map((f, idx) => [f, idx] as const)
    .filter(([f]) => f.mode !== 'walk');
  const walkFriends = friends
    .map((f, idx) => [f, idx] as const)
    .filter(([f]) => f.mode === 'walk');

  if (roadFriends.length > 0) {
    const matrix = await fetchTravelMatrix(
      roadFriends.map(([f]) => f),
      places,
      signal,
      'road',
    );
    roadFriends.forEach(([, idx], i) => {
      result[idx] = matrix[i];
    });
  }

  if (walkFriends.length > 0) {
    const matrix = await fetchTravelMatrix(
      walkFriends.map(([f]) => f),
      places,
      signal,
      'foot',
    );
    walkFriends.forEach(([, idx], i) => {
      result[idx] = matrix[i];
    });
  }

  return result;
}

let nextFriendNum = 0;
const nextFriendId = () => `f${++nextFriendNum}`;

export function App() {
  const mapRef = useRef<MapViewHandle>(null);

  const [friends, setFriends] = useState<Friend[]>([]);
  const [placeType, setPlaceType] = useState<PlaceType>('cafe');
  const [nameDraft, setNameDraft] = useState('');
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'done'>('idle');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [placesReady, setPlacesReady] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [rawMatrix, setRawMatrix] = useState<(number | null)[][]>([]);
  const [traffic, setTraffic] = useState<TrafficLevel>('normal');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [area, setArea] = useState<SearchArea>('auto');
  const [selectedId, setSelectedId] = useState('');
  const [routesLoading, setRoutesLoading] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const geoPromiseRef = useRef<Promise<LatLon | null> | null>(null);

  if (!hasShareHash() && !geoPromiseRef.current) {
    geoPromiseRef.current = getCurrentLocation();
  }

  const friendsRef = useRef(friends);
  friendsRef.current = friends;
  const searchStateRef = useRef(searchState);
  searchStateRef.current = searchState;
  const nameDraftRef = useRef(nameDraft);
  nameDraftRef.current = nameDraft;
  const placeTypeRef = useRef(placeType);
  placeTypeRef.current = placeType;
  const trafficRef = useRef(traffic);
  trafficRef.current = traffic;
  const areaRef = useRef(area);
  areaRef.current = area;
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const searchedFriendsRef = useRef<Friend[]>([]);
  const searchAbortRef = useRef<AbortController | null>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const lastHashRef = useRef('');

  const schedule = (ms: number, fn: () => void) => {
    timersRef.current.push(setTimeout(fn, ms));
  };

  const showToast = useCallback(
    (text: string, kind: 'info' | 'error' = 'info', action?: ToastAction) => {
      clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), text, kind, action });
      toastTimerRef.current = setTimeout(
        () => setToast(null),
        kind === 'error' ? 7000 : 3500,
      );
    },
    [],
  );

  const setUrlHash = (hash: string) => {
    lastHashRef.current = hash;
    history.replaceState(null, '', hash || location.pathname + location.search);
  };

  const resetResults = useCallback((clearHash = true) => {
    searchAbortRef.current?.abort();
    routeAbortRef.current?.abort();
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    mapRef.current?.clearResults();
    setPlaces([]);
    setRawMatrix([]);
    setResultsOpen(false);
    setPlacesReady(false);
    setRoutesLoading(false);
    setSearchState('idle');
    if (clearHash && location.hash) setUrlHash('');
  }, []);

  const fetchRoutesForPlace = async (
    group: Friend[],
    dest: LatLon,
    signal: AbortSignal,
  ): Promise<([number, number][] | null)[]> =>
    Promise.all(
      group.map((friend) =>
        fetchRouteGeometry(
          friend,
          dest,
          signal,
          friend.mode === 'walk' ? 'foot' : 'road',
        ).catch((err) => (isAbortError(err) ? Promise.reject(err) : null)),
      ),
    );

  const runFind = useCallback(
    async (group = friendsRef.current, type = placeTypeRef.current) => {
      if (group.length < 2) return;
      resetResults(false);

      const controller = new AbortController();
      searchAbortRef.current = controller;
      searchedFriendsRef.current = group;
      setSearchState('loading');
      setToast(null);

      const mid = centroid(group);
      mapRef.current?.showMidpoint(mid);
      mapRef.current?.fitTo([...group, mid]);
      schedule(3000, () => setResultsOpen(true));

      try {
        const radii = areaRef.current === 'auto' ? AUTO_RADII : [Number(areaRef.current)];
        const { places: found } = await findNearbyPlaces(type, mid, controller.signal, radii);
        const candidates = nearestPlaces(found);
        if (candidates.length === 0) throw new NoPlacesError();

        const matrix = await computeMatrix(group, candidates, controller.signal);
        const allRanked = rankPlaces(
          candidates,
          applyTraffic(
            matrix,
            group.map((f) => f.mode),
            trafficRef.current,
          ),
          Infinity,
        );
        if (allRanked.length === 0) throw new NoPlacesError();

        const topRanked = filterAndSortPlaces(allRanked, filtersRef.current);
        const winner = topRanked[0] ?? allRanked[0];
        const routes = await fetchRoutesForPlace(group, winner, controller.signal);
        if (controller.signal.aborted) return;

        timersRef.current.forEach(clearTimeout);
        timersRef.current = [];

        const visible = topRanked.length ? topRanked : [winner];
        const visibleIds = new Set(visible.map((p) => p.id));
        const otherPlaces = candidates.filter((p) => !visibleIds.has(p.id));

        setPlaces(candidates);
        setRawMatrix(matrix);
        setSelectedId(winner.id);
        setSearchState('done');
        setUrlHash(encodeShareHash(type, group, trafficRef.current));
        mapRef.current?.fitTo([...group, winner], 1000, true);

        schedule(300, () =>
          mapRef.current?.drawRoutes(
            routes,
            group.map((f) => f.color),
            true,
          ),
        );
        schedule(700, () => mapRef.current?.showPlaces(visible, otherPlaces, winner.id, true));
        schedule(1400, () => {
          setPlacesReady(true);
          setResultsOpen(true);
        });

        if (routes.every((r) => r === null)) {
          schedule(1600, () =>
            showToast("Couldn't draw the routes, but the travel times are accurate.", 'info'),
          );
        }
      } catch (err) {
        timersRef.current.forEach(clearTimeout);
        timersRef.current = [];
        if (controller.signal.aborted || isAbortError(err)) return;

        console.warn('Search failed:', err);
        setSearchState('idle');
        setResultsOpen(false);
        if (err instanceof NoPlacesError) {
          showToast(NO_PLACES_MSG, 'error');
        } else {
          mapRef.current?.showMidpoint(null);
          showToast(SERVER_BUSY_MSG, 'error', {
            label: 'Try again',
            run: () => void runFind(group, type),
          });
        }
      }
    },
    [resetResults, showToast],
  );

  const allRanked = useMemo(
    () =>
      rawMatrix.length
        ? rankPlaces(
          places,
          applyTraffic(
            rawMatrix,
            searchedFriendsRef.current.map((f) => f.mode),
            traffic,
          ),
          Infinity,
        )
        : [],
    [places, rawMatrix, traffic],
  );

  const visibleRanked = useMemo(
    () => filterAndSortPlaces(allRanked, filters),
    [allRanked, filters],
  );

  const selectPlace = useCallback(
    async (placeId: string) => {
      const target = visibleRanked.find((p) => p.id === placeId);
      if (!target || searchStateRef.current !== 'done') return;

      const group = searchedFriendsRef.current;
      setSelectedId(placeId);
      mapRef.current?.selectPlace(placeId);

      const mirrored = group.map((f) => ({
        lat: 2 * target.lat - f.lat,
        lon: 2 * target.lon - f.lon,
      }));
      mapRef.current?.fitTo([...group, ...mirrored, target], 1100, true);

      routeAbortRef.current?.abort();
      const controller = new AbortController();
      routeAbortRef.current = controller;
      mapRef.current?.drawRoutes([], [], false);
      setRoutesLoading(true);

      try {
        const routes = await fetchRoutesForPlace(group, target, controller.signal);
        if (controller.signal.aborted) return;
        setRoutesLoading(false);
        mapRef.current?.drawRoutes(
          routes,
          group.map((f) => f.color),
          true,
        );
        if (routes.every((r) => r === null)) {
          showToast(SERVER_BUSY_MSG, 'error', {
            label: 'Try again',
            run: () => void selectPlace(placeId),
          });
        }
      } catch (err) {
        if (!isAbortError(err)) setRoutesLoading(false);
      }
    },
    [visibleRanked, showToast],
  );

  const visibleIdsKey = visibleRanked.map((p) => p.id).join('|');
  useEffect(() => {
    if (searchStateRef.current !== 'done' || !placesReady) return;
    const ids = new Set(visibleRanked.map((p) => p.id));
    const otherPlaces = places.filter((p) => !ids.has(p.id));
    const nextSelected = ids.has(selectedId) ? selectedId : visibleRanked[0]?.id;
    mapRef.current?.showPlaces(visibleRanked, otherPlaces, nextSelected ?? '', false);
    if (nextSelected && nextSelected !== selectedId) {
      void selectPlace(nextSelected);
    }
  }, [visibleIdsKey]);

  useEffect(() => {
    if (searchStateRef.current === 'done') {
      setUrlHash(encodeShareHash(placeTypeRef.current, searchedFriendsRef.current, traffic));
    }
  }, [traffic]);

  const addFriend = useCallback(
    (name: string, loc: { lat: number; lon: number; label: string }) => {
      const current = friendsRef.current;
      if (current.length >= MAX_FRIENDS) {
        showToast(`You can add up to ${MAX_FRIENDS} friends.`);
        return null;
      }
      if (searchStateRef.current !== 'idle') resetResults();

      const friend: Friend = {
        id: nextFriendId(),
        name: name.trim() || `Friend ${current.length + 1}`,
        lat: loc.lat,
        lon: loc.lon,
        label: loc.label || 'Dropped pin',
        color: pickColor(current.map((f) => f.color)),
        mode: 'car',
      };
      const updated = [...current, friend];
      friendsRef.current = updated;
      setFriends(updated);
      setNameDraft('');
      return friend;
    },
    [resetResults, showToast],
  );

  const handleMapClick = useCallback(
    async (point: LatLon) => {
      if (searchStateRef.current === 'loading') return;
      const added = addFriend(nameDraftRef.current, { ...point, label: 'Dropped pin' });
      if (!added) return;
      const label = await reverseGeocode(point);
      setFriends((prev) => prev.map((f) => (f.id === added.id ? { ...f, label } : f)));
    },
    [addFriend],
  );

  const handleRemoveFriend = (id: string) => {
    if (searchStateRef.current !== 'idle') resetResults();
    setFriends((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCycleMode = (id: string) => {
    const updated = friendsRef.current.map((f) =>
      f.id === id
        ? { ...f, mode: TRAVEL_MODES[(TRAVEL_MODES.indexOf(f.mode) + 1) % TRAVEL_MODES.length] }
        : f,
    );
    friendsRef.current = updated;
    setFriends(updated);
    if (searchStateRef.current !== 'idle' && updated.length >= 2) {
      void runFind(updated, placeTypeRef.current);
    }
  };

  const handleAreaChange = (nextArea: SearchArea) => {
    if (nextArea === area) return;
    setArea(nextArea);
    areaRef.current = nextArea;
    if (searchStateRef.current !== 'idle' && searchedFriendsRef.current.length >= 2) {
      void runFind(searchedFriendsRef.current, placeTypeRef.current);
    }
  };

  const handleTypeChange = (nextType: PlaceType) => {
    if (nextType === placeType) return;
    setPlaceType(nextType);
    placeTypeRef.current = nextType;
    if (searchStateRef.current !== 'idle' && searchedFriendsRef.current.length >= 2) {
      void runFind(searchedFriendsRef.current, nextType);
    }
  };

  const handleShare = async () => {
    const url =
      location.origin +
      location.pathname +
      encodeShareHash(placeType, searchedFriendsRef.current, traffic);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    showToast('Link copied. Share it with your group.');
  };

  const applyHash = useCallback(() => {
    const hash = location.hash;
    if (!hash || hash === lastHashRef.current) return;
    const payload = decodeShareHash(hash);
    if (!payload) {
      setUrlHash('');
      showToast('That link looks broken, so we started fresh.');
      return;
    }

    resetResults(false);
    lastHashRef.current = hash;

    const loaded: Friend[] = [];
    payload.friends.forEach((f) => {
      loaded.push({
        id: nextFriendId(),
        name: f.n,
        lat: f.lat,
        lon: f.lon,
        label: f.label || 'Dropped pin',
        color: pickColor(loaded.map((x) => x.color)),
        mode: f.m ?? 'car',
      });
    });

    setTraffic(payload.t ?? 'normal');
    trafficRef.current = payload.t ?? 'normal';
    setPlaceType(payload.type);
    placeTypeRef.current = payload.type;
    setFriends([]);
    friendsRef.current = [];
    mapRef.current?.fitTo(loaded, 800);

    loaded.forEach((_, idx) =>
      schedule(500 + idx * 150, () => {
        friendsRef.current = loaded.slice(0, idx + 1);
        setFriends(friendsRef.current);
      }),
    );

    schedule(500 + loaded.length * 150 + 450, () => {
      if (loaded.length >= 2) void runFind(loaded, payload.type);
    });
  }, [runFind, resetResults, showToast]);

  useEffect(() => {
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, [applyHash]);

  const canAutoPanToUser = () =>
    friendsRef.current.length === 0 &&
    searchStateRef.current === 'idle' &&
    !mapRef.current?.userMoved();

  const centerOnUser = async () => {
    const map = mapRef.current;
    const pos = await (geoPromiseRef.current ?? Promise.resolve(null));
    if (map && pos && canAutoPanToUser()) {
      map.showHere(pos);
      await map.glideTo(pos, USER_ZOOM, 1400);
    }
  };

  const handleLocateMe = async () => {
    const map = mapRef.current;
    if (!map) return;
    const pos = await getCurrentLocation(15000);
    if (pos) {
      map.showHere(pos);
      await map.glideTo(pos, USER_ZOOM, 1200);
    } else {
      showToast('Location access is blocked. Enable location in your browser to center on you.');
    }
  };

  const handleMapReady = () => {
    if (hasShareHash()) {
      applyHash();
    } else {
      void centerOnUser();
    }
  };

  return (
    <div className={`app${resultsOpen ? ' results-open' : ''}`}>
      <MapView
        ref={mapRef}
        friends={friends}
        onReady={handleMapReady}
        onMapClick={handleMapClick}
        onPlaceClick={(id) => void selectPlace(id)}
        onError={() =>
          showToast("The map couldn't load. Check your connection and refresh the page.", 'error')
        }
      />

      <FriendsCard
        friends={friends}
        placeType={placeType}
        busy={searchState === 'loading'}
        nameDraft={nameDraft}
        onNameDraft={setNameDraft}
        getBias={() => mapRef.current?.center() ?? DEFAULT_CENTER}
        onAdd={(name, loc) => void addFriend(name, loc)}
        onRemove={handleRemoveFriend}
        onType={handleTypeChange}
        area={area}
        onArea={handleAreaChange}
        onMode={handleCycleMode}
        onFind={() => void runFind()}
      />

      <ResultsPanel
        open={resultsOpen}
        loading={searchState === 'loading' || !placesReady}
        placeTypeIsFood={
          placeType === 'cafe' || placeType === 'restaurant' || placeType === 'fast_food'
        }
        friends={searchedFriendsRef.current}
        ranked={visibleRanked}
        totalCount={allRanked.length}
        friendModes={searchedFriendsRef.current.map((f) => f.mode)}
        filters={filters}
        onFilters={setFilters}
        traffic={traffic}
        onTraffic={setTraffic}
        placeType={placeType}
        selectedId={selectedId}
        routesLoading={routesLoading}
        onSelect={(id) => void selectPlace(id)}
        onShare={() => void handleShare()}
        onClose={() => resetResults()}
      />

      {searchState === 'loading' && (
        <div className="loading-pill" role="status" data-testid="loading">
          <span className="spinner" aria-hidden="true" />
          Finding the fairest spot...
        </div>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />

      <button
        className="locate-fab"
        onClick={() => void handleLocateMe()}
        title="Center on my current location"
        aria-label="Center on my current location"
        data-testid="locate-btn"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
      </button>
    </div>
  );
}

