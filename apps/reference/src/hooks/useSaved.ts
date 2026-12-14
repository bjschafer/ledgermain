import { useSyncExternalStore } from "react";

import {
  clearRecents,
  createCollection,
  deleteCollection,
  EMPTY_SAVED,
  encodeSavedBackup,
  mergeSaved,
  moveCollectionEntry,
  readSaved,
  recordRecent,
  removeCollectionEntry,
  removeFavorite,
  removeRecent,
  renameCollection,
  SAVED_STORAGE_KEY,
  setCollectionEntry,
  setFavorite,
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

/** The storage event another tab fires; true while the hook is in use. */
let listening = false;
let rawSeen: string | null = null;
// Once a deliberate save fails, don't overwrite the in-memory copy with a
// different tab's data or write that diverged copy over the other tab.
let tabOnly = false;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Blocked storage throws on access, not only on write.
    return null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!listening) {
    listening = true;
    window.addEventListener("storage", onOtherTabWrite);
  }
  return () => {
    listeners.delete(listener);
    if (listening && listeners.size === 0) {
      listening = false;
      window.removeEventListener("storage", onOtherTabWrite);
    }
  };
}

function onOtherTabWrite(event: StorageEvent): void {
  if (event.key === null || event.key === SAVED_STORAGE_KEY) refresh();
}

function readStoredData(): SavedData {
  const previous = snapshot?.data ?? EMPTY_SAVED;
  const store = storage();
  if (!store || tabOnly) return previous;
  try {
    const raw = store.getItem(SAVED_STORAGE_KEY);
    if (raw === rawSeen) return previous;
    rawSeen = raw;
    return readSaved(store, raw);
  } catch {
    return previous;
  }
}

function getSnapshot(): SavedSnapshot {
  snapshot ??= { data: readStoredData(), notice: null };
  return snapshot;
}

/** Read before mutations too: the other tab's storage event may still be queued. */
function refresh(): SavedSnapshot {
  const current = getSnapshot();
  const data = readStoredData();
  if (data !== current.data) publish(data, current.notice);
  return getSnapshot();
}

function publish(data: SavedData, notice: string | null): void {
  snapshot = { data, notice };
  for (const listener of listeners) listener();
}

function commit(next: SavedData, explicit = true): void {
  const current = getSnapshot();
  if (next === current.data) return;
  const raw = tabOnly ? null : writeSaved(next, storage());
  if (raw !== null) {
    rawSeen = raw;
    publish(next, current.notice);
  } else if (explicit && !tabOnly) {
    tabOnly = true;
    publish(next, STORAGE_NOTICE);
  } else {
    publish(next, current.notice);
  }
}

export function useSaved(): SavedSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setSavedFavorite(ref: SavedRef, saved: boolean): void {
  const current = refresh();
  const { data, result } = setFavorite(current.data, ref, saved);
  if (result === "full") {
    publish(current.data, FULL_NOTICE);
    return;
  }
  commit(data);
}

export function recordSavedRecent(ref: SavedRef): void {
  commit(recordRecent(refresh().data, ref), false);
}

export function removeSavedFavorite(key: string): void {
  commit(removeFavorite(refresh().data, key));
}

export function removeSavedRecent(key: string): void {
  commit(removeRecent(refresh().data, key));
}

export function clearSavedRecents(): void {
  commit(clearRecents(refresh().data));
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

export function createSavedCollection(
  name: string,
  initialRef?: SavedRef,
): {
  id: string | null;
  result: "created" | "invalid" | "full";
} {
  const current = refresh();
  const taken = new Set(current.data.collections.map((collection) => collection.id));
  const id = randomCollectionId(taken);
  const { data, result } = createCollection(current.data, id, name, Date.now(), initialRef);
  if (result === "created") {
    commit(data);
    return { id, result };
  }
  if (result === "full") publish(current.data, LISTS_FULL_NOTICE);
  return { id: null, result: result === "full" ? "full" : "invalid" };
}

export type SavedRenameResult = "renamed" | "invalid" | "missing" | "full";

export function renameSavedCollection(id: string, name: string): SavedRenameResult {
  const current = refresh();
  const { data, result } = renameCollection(current.data, id, name);
  if (result === "renamed") commit(data);
  else if (result === "full") publish(current.data, LISTS_FULL_NOTICE);
  return result;
}

export function deleteSavedCollection(id: string): void {
  commit(deleteCollection(refresh().data, id));
}

export function setSavedCollectionEntry(
  collectionId: string,
  ref: SavedRef,
  included: boolean,
): void {
  const current = refresh();
  const { data, result } = setCollectionEntry(current.data, collectionId, ref, included);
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
  commit(removeCollectionEntry(refresh().data, collectionId, key));
}

export function moveSavedCollectionEntry(
  collectionId: string,
  key: string,
  direction: -1 | 1,
): { moved: boolean; index: number } {
  const current = refresh();
  const { data, moved, index } = moveCollectionEntry(current.data, collectionId, key, direction);
  if (moved) commit(data);
  return { moved, index };
}

export function importSavedBackup(
  incoming: SavedData,
  previewed: SavedData,
): SavedMergeSummary | null {
  const current = refresh();
  if (current.data !== previewed) return null;
  const { data, summary } = mergeSaved(current.data, incoming);
  commit(data);
  return summary;
}

export function downloadSavedBackup(): void {
  const data = refresh().data;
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
