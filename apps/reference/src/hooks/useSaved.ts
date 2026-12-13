import { useSyncExternalStore } from "react";

import {
  clearRecents,
  readSaved,
  recordRecent,
  removeFavorite,
  removeRecent,
  toggleFavorite,
  writeSaved,
  type SavedData,
  type SavedRef,
} from "../model/savedStore.js";

export interface SavedSnapshot {
  data: SavedData;
  /** One line, shown once, when a write could not reach this device's storage. */
  notice: string | null;
}

const STORAGE_NOTICE = "Saved lists could not be stored on this device. Changes stay in this tab.";
const FULL_NOTICE = "Saved favorites are full. Remove one before adding another.";

let snapshot: SavedSnapshot | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Blocked storage throws on access, not only on write.
    return null;
  }
}

function getSnapshot(): SavedSnapshot {
  snapshot ??= { data: readSaved(storage()), notice: null };
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(data: SavedData, notice: string | null): void {
  snapshot = { data, notice };
  for (const listener of listeners) listener();
}

function commit(next: SavedData): void {
  const current = getSnapshot();
  if (next === current.data) return;
  const stored = writeSaved(next, storage());
  publish(next, stored ? current.notice : STORAGE_NOTICE);
}

export function useSaved(): SavedSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function toggleSavedFavorite(ref: SavedRef): void {
  const current = getSnapshot();
  const { data, result } = toggleFavorite(current.data, ref);
  if (result === "full") {
    publish(current.data, FULL_NOTICE);
    return;
  }
  commit(data);
}

export function recordSavedRecent(ref: SavedRef): void {
  commit(recordRecent(getSnapshot().data, ref));
}

export function removeSavedFavorite(key: string): void {
  commit(removeFavorite(getSnapshot().data, key));
}

export function removeSavedRecent(key: string): void {
  commit(removeRecent(getSnapshot().data, key));
}

export function clearSavedRecents(): void {
  commit(clearRecents(getSnapshot().data));
}

export function dismissSavedNotice(): void {
  const current = getSnapshot();
  if (current.notice !== null) publish(current.data, null);
}
