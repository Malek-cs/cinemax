import { useSyncExternalStore } from 'react';

// Fired after this tab writes to localStorage, so every component that reads
// the same key re-renders (the native "storage" event only fires in other tabs).
export const STORAGE_CHANGE_EVENT = 'cinemax-storage';

export function notifyStorageChange(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STORAGE_CHANGE_EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  window.addEventListener(STORAGE_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(STORAGE_CHANGE_EVENT, callback);
  };
}

/**
 * Raw localStorage string for `key`, or null. Returns null during server
 * rendering and hydration, then the stored value, so markup never mismatches.
 */
export function useStoredValue(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null
  );
}
