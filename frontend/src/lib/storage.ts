import type { PlacePoint } from '../types/transit';

export type SavedSlot = 'home' | 'college' | 'work';

export interface SavedPlacesMap {
  home?: PlacePoint;
  college?: PlacePoint;
  work?: PlacePoint;
}

export interface RecentTrip {
  id: string;
  origin: PlacePoint;
  destination: PlacePoint;
  timestamp: number;
}

const SAVED_KEY = 'kolkata_go_saved_places_v1';
const RECENT_KEY = 'kolkata_go_recent_trips_v1';
const MAX_RECENT = 5;

export function loadSavedPlaces(): SavedPlacesMap {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SavedPlacesMap) : {};
  } catch {
    return {};
  }
}

export function savePlaceSlot(slot: SavedSlot, place: PlacePoint | null): SavedPlacesMap {
  const cur = loadSavedPlaces();
  const next: SavedPlacesMap = { ...cur };
  if (place) {
    next[slot] = { ...place };
  } else {
    delete next[slot];
  }
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function loadRecentTrips(): RecentTrip[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentTrip[]).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function addRecentTrip(origin: PlacePoint, destination: PlacePoint): RecentTrip[] {
  const key = `${origin.name.toLowerCase()}__${destination.name.toLowerCase()}`;
  const cur = loadRecentTrips().filter(
    (t) => `${t.origin.name.toLowerCase()}__${t.destination.name.toLowerCase()}` !== key
  );
  const next: RecentTrip[] = [
    {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      origin: { ...origin },
      destination: { ...destination },
      timestamp: Date.now(),
    },
    ...cur,
  ].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearRecentTrips(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
}
