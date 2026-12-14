import { useSyncExternalStore } from "react";

import {
  clearRecents,
  createCollection,
  deleteCollection,
  encodeSavedBackup,
  mergeSaved,
  moveCollectionEntry,
  readSaved,
  recordRecent,
  removeCollectionEntry,
  removeFavorite,
  removeRecent,
  renameCollection,
  toggleCollectionEntry,
  toggleFavorite,
  writeSaved,
  type SavedData,
  type SavedMergeSummary,
  type SavedRef,
} from "../model/savedStore.js";

export interface SavedSnapshot {
  data: SavedData;
  /** One line, shown once, when a write could not reach this device's storage. */
  notice: string | null;
}

const STORAGE_NOTICE = "Saved lists could not be stored on this device. Changes stay in this tab.";
const FULL_NOTICE = "Saved favorites are full. Remove one before adding another.";
const COLLECTION_FULL_NOTICE = "This collection is full. Remove an entry before adding another.";
const LISTS_FULL_NOTICE = "Saved lists are full. Remove something before adding more.";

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

function randomCollectionId(taken: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (!taken.has(id)) return id;
  }
}

export function createSavedCollection(name: string): {
  id: string | null;
  result: "created" | "invalid" | "full";
} {
  const current = getSnapshot();
  const taken = new Set(current.data.collections.map((collection) => collection.id));
  const id = randomCollectionId(taken);
  const { data, result } = createCollection(current.data, id, name, Date.now());
  if (result === "created") {
    commit(data);
    return { id, result };
  }
  if (result === "full") publish(current.data, LISTS_FULL_NOTICE);
  return { id: null, result: result === "full" ? "full" : "invalid" };
}

export function renameSavedCollection(id: string, name: string): boolean {
  const { data, result } = renameCollection(getSnapshot().data, id, name);
  if (result === "renamed") commit(data);
  return result === "renamed";
}

export function deleteSavedCollection(id: string): void {
  commit(deleteCollection(getSnapshot().data, id));
}

export function toggleSavedCollectionEntry(collectionId: string, ref: SavedRef): void {
  const current = getSnapshot();
  const { data, result } = toggleCollectionEntry(current.data, collectionId, ref);
  if (result === "full") {
    publish(current.data, COLLECTION_FULL_NOTICE);
    return;
  }
  if (result === "lists-full") {
    publish(current.data, LISTS_FULL_NOTICE);
    return;
  }
  commit(data);
}

export function removeSavedCollectionEntry(collectionId: string, key: string): void {
  commit(removeCollectionEntry(getSnapshot().data, collectionId, key));
}

export function moveSavedCollectionEntry(
  collectionId: string,
  key: string,
  direction: -1 | 1,
): { moved: boolean; index: number } {
  const current = getSnapshot();
  const { data, moved, index } = moveCollectionEntry(current.data, collectionId, key, direction);
  if (moved) commit(data);
  return { moved, index };
}

export function importSavedBackup(incoming: SavedData): SavedMergeSummary {
  const current = getSnapshot();
  const { data, summary } = mergeSaved(current.data, incoming);
  commit(data);
  return summary;
}

export function downloadSavedBackup(): void {
  const data = getSnapshot().data;
  const blob = new Blob([encodeSavedBackup(data, Date.now())], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ledgermain-saved-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
