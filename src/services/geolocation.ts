import type { LatLon } from '../types';

export async function getCurrentLocation(timeoutMs = 30000): Promise<LatLon | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation || !window.isSecureContext) {
    return null;
  }
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' });
    if (perm?.state === 'denied') return null;
  } catch {
    // Ignore permission API errors in unsupported browsers
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: false, maximumAge: 300000, timeout: timeoutMs },
    );
  });
}

