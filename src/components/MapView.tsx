import maplibregl from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { MAX_FRIENDS } from '../lib/constants';
import { initialLetter } from '../lib/geo';
import type { Friend, LatLon, Place, RankedPlace } from '../types';

const GEOAPIFY_API_KEY = import.meta.env.VITE_GEOAPIFY_API_KEY ?? '';
const MAP_STYLE = `https://maps.geoapify.com/v1/styles/dark-matter/style.json?apiKey=${GEOAPIFY_API_KEY}`;
const INDIA_BOUNDS: [[number, number], [number, number]] = [
  [68.5, 7.5],
  [97, 35],
];

const routeSourceId = (index: number) => `route-${index}`;

function lineFeature(coordinates: [number, number][]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'LineString' as const,
      coordinates,
    },
  };
}

function cumulativeLengths(coords: [number, number][]): number[] {
  const dists = [0];
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i][0] - coords[i - 1][0];
    const dy = coords[i][1] - coords[i - 1][1];
    dists.push(dists[i - 1] + Math.hypot(dx, dy));
  }
  return dists;
}

function sliceLine(coords: [number, number][], cum: number[], t: number): [number, number][] {
  const total = cum[cum.length - 1];
  if (t >= 1 || total === 0) return coords;
  const target = total * t;
  let i = 1;
  while (i < cum.length && cum[i] < target) i++;
  const prev = coords[i - 1];
  const next = coords[Math.min(i, coords.length - 1)];
  const segLen = cum[i] - cum[i - 1] || 1;
  const frac = (target - cum[i - 1]) / segLen;
  return [...coords.slice(0, i), [prev[0] + (next[0] - prev[0]) * frac, prev[1] + (next[1] - prev[1]) * frac]];
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIntro = (t: number) => 1 - (1 - t ** 1.4) ** 4;

function animateRoute(
  map: maplibregl.Map,
  sourceId: string,
  coords: [number, number][],
  duration = 1200,
  delay = 0,
): () => void {
  const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
  if (!source || coords.length < 2) return () => {};

  const cum = cumulativeLengths(coords);
  let rafId = 0;
  let startAt = 0;
  let cancelled = false;

  source.setData(lineFeature([coords[0], coords[0]]));

  const step = (now: number) => {
    if (cancelled) return;
    if (!startAt) startAt = now + delay;
    const progress = Math.max(0, Math.min(1, (now - startAt) / duration));
    source.setData(lineFeature(sliceLine(coords, cum, easeOutCubic(progress))));
    if (progress < 1) {
      rafId = requestAnimationFrame(step);
    }
  };

  rafId = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    cancelAnimationFrame(rafId);
  };
}

function initRouteLayers(map: maplibregl.Map) {
  const firstSymbol = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
  for (let i = 0; i < MAX_FRIENDS; i++) {
    const id = routeSourceId(i);
    if (map.getSource(id)) continue;
    map.addSource(id, { type: 'geojson', data: lineFeature([]) });
    map.addLayer(
      {
        id: `${id}-glow`,
        type: 'line',
        source: id,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 12, 'line-opacity': 0.18, 'line-blur': 8 },
      },
      firstSymbol,
    );
    map.addLayer(
      {
        id: `${id}-line`,
        type: 'line',
        source: id,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.85 },
      },
      firstSymbol,
    );
  }
}

function setRouteColor(map: maplibregl.Map, index: number, color: string) {
  const id = routeSourceId(index);
  map.setPaintProperty(`${id}-glow`, 'line-color', color);
  map.setPaintProperty(`${id}-line`, 'line-color', color);
}

function clearRouteSources(map: maplibregl.Map) {
  for (let i = 0; i < MAX_FRIENDS; i++) {
    const src = map.getSource(routeSourceId(i)) as maplibregl.GeoJSONSource | undefined;
    src?.setData(lineFeature([]));
  }
}

function getResponsivePadding(resultsOpen = false) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w < 900) {
    if (resultsOpen) {
      return { top: 40, bottom: Math.round(h * 0.64) + 24, left: 36, right: 36 };
    }
    const card = document.querySelector('.friends-card');
    return {
      top: card ? Math.min(card.getBoundingClientRect().bottom + 24, h - 200) : 60,
      bottom: 40,
      left: 36,
      right: 36,
    };
  }
  return { top: 80, bottom: 80, left: 444, right: 484 };
}

function boundsFromPoints(points: LatLon[]): maplibregl.LngLatBounds {
  const bounds = new maplibregl.LngLatBounds();
  points.forEach((p) => bounds.extend([p.lon, p.lat]));
  return bounds;
}

function waitMoveEnd(map: maplibregl.Map, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      map.off('moveend', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    map.on('moveend', done);
  });
}

function tileGrid(point: LatLon, zoom: number, rx: number, ry: number): [number, number][] {
  const n = 2 ** zoom;
  const latRad = (point.lat * Math.PI) / 180;
  const cx = Math.floor(((point.lon + 180) / 360) * n);
  const cy = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  const tiles: [number, number][] = [];
  for (let dx = -rx; dx <= rx; dx++) {
    for (let dy = -ry; dy <= ry; dy++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (tx >= 0 && tx < n && ty >= 0 && ty < n) tiles.push([tx, ty]);
    }
  }
  return tiles;
}

function stopMapPropagation(el: HTMLElement) {
  for (const evt of ['mousedown', 'mouseup', 'click', 'dblclick', 'touchstart'] as const) {
    el.addEventListener(evt, (e) => e.stopPropagation());
  }
}

export interface MapViewHandle {
  center: () => LatLon;
  drift: (duration: number) => void;
  flyIntro: (target: LatLon, zoom: number, duration: number) => Promise<void>;
  glideTo: (target: LatLon, zoom: number, duration: number) => Promise<void>;
  jumpTo: (target: LatLon, zoom: number) => void;
  prefetch: (target: LatLon, targetZoom: number) => void;
  showHere: (point: LatLon | null) => void;
  userMoved: () => boolean;
  fitTo: (points: LatLon[], duration?: number, resultsOpen?: boolean) => void;
  showMidpoint: (point: LatLon | null) => void;
  showPlaces: (
    ranked: RankedPlace[],
    otherPlaces: Place[],
    selectedId: string,
    animatePop: boolean,
  ) => void;
  selectPlace: (id: string) => void;
  drawRoutes: (
    routes: ([number, number][] | null)[],
    colors: string[],
    animate: boolean,
  ) => void;
  clearResults: () => void;
}

interface MapViewProps {
  friends: Friend[];
  onReady: () => void;
  onMapClick: (point: LatLon) => void;
  onPlaceClick: (placeId: string) => void;
  onError: () => void;
}

export const MapView = forwardRef<MapViewHandle, MapViewProps>(function MapView(
  { friends, onReady, onMapClick, onPlaceClick, onError },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hereMarkerRef = useRef<maplibregl.Marker | null>(null);
  const userMovedRef = useRef(false);
  const friendMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const placeMarkersRef = useRef<{ id: string; marker: maplibregl.Marker; el: HTMLElement }[]>([]);
  const midpointMarkerRef = useRef<maplibregl.Marker | null>(null);
  const cancelAnimationsRef = useRef<(() => void)[]>([]);

  const callbacksRef = useRef({ onReady, onMapClick, onPlaceClick, onError });
  callbacksRef.current = { onReady, onMapClick, onPlaceClick, onError };

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      bounds: INDIA_BOUNDS,
      fitBoundsOptions: { padding: 40 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });

    map.touchZoomRotate.disableRotation();
    map.addControl(
      new maplibregl.AttributionControl({
        compact: false,
        customAttribution: 'Search: Photon · Routing: OSRM',
      }),
      'bottom-left',
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');

    map.on('load', () => {
      initRouteLayers(map);
      callbacksRef.current.onReady();
    });

    map.on('movestart', (e) => {
      if (e.originalEvent) userMovedRef.current = true;
    });

    map.on('click', (e) => {
      const target = e.originalEvent.target as HTMLElement | null;
      if (target?.tagName === 'CANVAS') {
        callbacksRef.current.onMapClick({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      }
    });

    let errored = false;
    map.on('error', (e) => {
      console.warn('Map error', e.error?.message);
      if (!map.isStyleLoaded() && !errored) {
        errored = true;
        callbacksRef.current.onError();
      }
    });

    mapRef.current = map;

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') map.resize();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const markers = friendMarkersRef.current;
    const activeIds = new Set(friends.map((f) => f.id));

    for (const [id, marker] of markers) {
      if (!activeIds.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    }

    for (const friend of friends) {
      const existing = markers.get(friend.id);
      if (existing) {
        existing.getElement().title = `${friend.name} · ${friend.label}`;
        continue;
      }

      const pin = document.createElement('div');
      pin.className = 'friend-pin';
      pin.title = `${friend.name} · ${friend.label}`;
      pin.dataset.testid = 'friend-pin';
      pin.style.setProperty('--c', friend.color);

      const inner = document.createElement('div');
      inner.className = 'friend-pin-inner';
      inner.textContent = initialLetter(friend.name);
      pin.appendChild(inner);
      stopMapPropagation(pin);

      markers.set(
        friend.id,
        new maplibregl.Marker({ element: pin }).setLngLat([friend.lon, friend.lat]).addTo(map),
      );
    }
  }, [friends]);

  useImperativeHandle(
    ref,
    () => {
      const getMap = () => mapRef.current!;
      const cancelRoutes = () => {
        cancelAnimationsRef.current.forEach((fn) => fn());
        cancelAnimationsRef.current = [];
      };
      const clearPlaces = () => {
        placeMarkersRef.current.forEach((p) => p.marker.remove());
        placeMarkersRef.current = [];
      };
      const highlightSelected = (selectedId: string) => {
        for (const item of placeMarkersRef.current) {
          item.el.classList.toggle('selected', item.id === selectedId);
        }
      };

      return {
        center() {
          const c = getMap().getCenter();
          return { lat: c.lat, lon: c.lng };
        },
        drift(duration) {
          getMap().easeTo({
            zoom: getMap().getZoom() + 0.45,
            duration,
            easing: (t) => t,
          });
        },
        flyIntro(target, zoom, duration) {
          const map = getMap();
          map.flyTo({
            center: [target.lon, target.lat],
            zoom,
            duration,
            curve: 1.3,
            easing: easeIntro,
            essential: true,
          });
          return waitMoveEnd(map, duration + 800);
        },
        glideTo(target, zoom, duration) {
          const map = getMap();
          map.flyTo({
            center: [target.lon, target.lat],
            zoom,
            duration,
            curve: 1.5,
            essential: true,
          });
          return waitMoveEnd(map, duration + 600);
        },
        jumpTo(target, zoom) {
          getMap().jumpTo({ center: [target.lon, target.lat], zoom });
        },
        prefetch(target, targetZoom) {
          const map = getMap();
          const startZoom = Math.floor(map.getZoom()) + 1;
          for (const sourceId of Object.keys(map.getStyle().sources)) {
            const src = map.getSource(sourceId) as
              | { type?: string; tiles?: string[]; maxzoom?: number }
              | undefined;
            const template = src?.type === 'vector' ? src.tiles?.[0] : undefined;
            if (!template || !/\{z\}.*\{x\}.*\{y\}/.test(template)) continue;
            const maxZoom = Math.min(Math.floor(targetZoom), src?.maxzoom ?? 14);
            for (let z = startZoom; z <= maxZoom; z++) {
              for (const [x, y] of tileGrid(target, z, 2, 1)) {
                const url = template
                  .replace('{z}', String(z))
                  .replace('{x}', String(x))
                  .replace('{y}', String(y));
                fetch(url, { credentials: 'same-origin' }).catch(() => {});
              }
            }
          }
        },
        showHere(point) {
          hereMarkerRef.current?.remove();
          hereMarkerRef.current = null;
          if (!point) return;
          const el = document.createElement('div');
          el.className = 'here';
          el.dataset.testid = 'here';
          el.innerHTML = '<span class="ring"></span><span class="dot"></span>';
          hereMarkerRef.current = new maplibregl.Marker({ element: el })
            .setLngLat([point.lon, point.lat])
            .addTo(getMap());
        },
        userMoved: () => userMovedRef.current,
        fitTo(points, duration = 900, resultsOpen = false) {
          if (points.length === 0) return;
          const map = getMap();
          const cam = map.cameraForBounds(boundsFromPoints(points), {
            padding: getResponsivePadding(resultsOpen),
            maxZoom: 15,
          });
          if (cam) {
            map.flyTo({ ...cam, duration, essential: true, curve: 1.2 });
          }
        },
        showMidpoint(point) {
          midpointMarkerRef.current?.remove();
          midpointMarkerRef.current = null;
          if (!point) return;
          const el = document.createElement('div');
          el.className = 'midpoint';
          el.dataset.testid = 'midpoint';
          el.innerHTML = '<span class="ring"></span><span class="ring r2"></span><span class="core"></span>';
          midpointMarkerRef.current = new maplibregl.Marker({ element: el })
            .setLngLat([point.lon, point.lat])
            .addTo(getMap());
        },
        showPlaces(ranked, otherPlaces, selectedId, animatePop) {
          clearPlaces();
          const map = getMap();

          const addMarker = (
            place: Place,
            cls: string,
            html: string,
            delayMs: number,
            clickable: boolean,
          ) => {
            const el = document.createElement('div');
            el.className = `place-marker ${cls}${animatePop ? ' pop' : ''}`;
            el.style.animationDelay = `${delayMs}ms`;
            el.innerHTML = html;
            el.title = place.name;
            stopMapPropagation(el);
            if (clickable) {
              el.addEventListener('click', () => callbacksRef.current.onPlaceClick(place.id));
            }
            const marker = new maplibregl.Marker({ element: el })
              .setLngLat([place.lon, place.lat])
              .addTo(map);
            placeMarkersRef.current.push({ id: place.id, marker, el });
          };

          otherPlaces.forEach((p, idx) => addMarker(p, 'place-dot', '', idx * 15, false));
          for (let i = ranked.length - 1; i >= 1; i--) {
            addMarker(
              ranked[i],
              'place-rank',
              `<span>${i + 1}</span>`,
              250 + (ranked.length - 1 - i) * 90,
              true,
            );
          }
          if (ranked[0]) {
            addMarker(
              ranked[0],
              'place-winner',
              '<span class="halo"></span><span class="star">★</span>',
              250 + ranked.length * 90 + 80,
              true,
            );
          }

          highlightSelected(selectedId);
          const selected = placeMarkersRef.current.find((p) => p.id === selectedId);
          selected?.el.style.setProperty('z-index', '3');
        },
        selectPlace(id) {
          highlightSelected(id);
          for (const item of placeMarkersRef.current) {
            item.el.style.zIndex = item.id === id ? '3' : '';
          }
        },
        drawRoutes(routes, colors, animate) {
          cancelRoutes();
          const map = getMap();
          clearRouteSources(map);
          routes.forEach((coords, idx) => {
            if (!coords) return;
            setRouteColor(map, idx, colors[idx]);
            cancelAnimationsRef.current.push(
              animate
                ? animateRoute(map, routeSourceId(idx), coords, 1200, idx * 60)
                : animateRoute(map, routeSourceId(idx), coords, 450),
            );
          });
        },
        clearResults() {
          cancelRoutes();
          clearPlaces();
          if (mapRef.current) clearRouteSources(mapRef.current);
          midpointMarkerRef.current?.remove();
          midpointMarkerRef.current = null;
        },
      };
    },
    [],
  );

  return <div ref={containerRef} className="map" data-testid="map" />;
});

