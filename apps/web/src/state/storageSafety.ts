/**
 * Browser side of `model/storageSafety.ts`: asking the browser to keep this
 * site's data, and remembering per device when each character was last exported.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { CharacterDoc } from "@pf1/schema";

import { characterExportFilename, characterExportJson } from "../model/exportCharacter.js";
import {
  clearsUnvisitedSites,
  parseExportRecords,
  type ExportRecord,
} from "../model/storageSafety.js";

const EXPORTS_KEY = "lm:pref:lastExports";
const NOTICE_KEY = "lm:pref:localCopyNoticeDismissed";

function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage disabled or full: the record lasts as long as the page.
  }
}

let exports = parseExportRecords(readItem(EXPORTS_KEY));
let noticeDismissed = readItem(NOTICE_KEY) === "1";
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Download a character as a file, and remember that this device did. */
export function downloadCharacter(doc: CharacterDoc): void {
  const url = URL.createObjectURL(
    new Blob([characterExportJson(doc)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = characterExportFilename(doc);
  a.click();
  URL.revokeObjectURL(url);

  exports = { ...exports, [doc.id]: { at: new Date().toISOString(), version: doc.version } };
  writeItem(EXPORTS_KEY, JSON.stringify(exports));
  notify();
}

export function useLastExport(characterId: string): ExportRecord | undefined {
  return useSyncExternalStore(subscribe, () => exports[characterId]);
}

/** `[dismissed, dismiss]` for the notice that this browser holds the only copy. */
export function useLocalCopyNotice(): [boolean, () => void] {
  const dismissed = useSyncExternalStore(subscribe, () => noticeDismissed);
  const dismiss = useCallback(() => {
    noticeDismissed = true;
    writeItem(NOTICE_KEY, "1");
    notify();
  }, []);
  return [dismissed, dismiss];
}

/** Whether this browser deletes the data of sites it hasn't shown in a week. */
export function browserClearsUnvisitedSites(): boolean {
  return clearsUnvisitedSites({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia("(display-mode: standalone)").matches,
  });
}

/**
 * Ask the browser not to clear this site when it runs low on space, where
 * asking is silent. Firefox answers with a permission prompt, so there it waits
 * for the button in Settings.
 */
export function requestPersistenceQuietly(): void {
  if (/Firefox\//.test(navigator.userAgent)) return;
  void navigator.storage?.persist?.().catch(() => false);
}

/**
 * Whether the browser has agreed to keep this site's data (undefined where it
 * can't say), and a way to ask. Asking may show a permission prompt.
 */
export function usePersistence(): { kept: boolean | undefined; ask: () => Promise<boolean> } {
  const [kept, setKept] = useState<boolean>();
  useEffect(() => {
    let alive = true;
    void navigator.storage?.persisted?.().then(
      (value) => alive && setKept(value),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  const ask = useCallback(async () => {
    const granted = await navigator.storage.persist().catch(() => false);
    setKept(granted);
    return granted;
  }, []);
  return { kept, ask };
}
