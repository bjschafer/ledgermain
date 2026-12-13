/**
 * Local persistence for character documents via Dexie (IndexedDB). This module
 * never talks to the server; `src/sync/` reconciles with it separately.
 *
 * `save()` bumps the optimistic-concurrency `version` and `updatedAt` so the
 * server can reject stale writes without changing the storage shape.
 */
import Dexie, { type Table } from "dexie";

import type { CharacterDoc } from "@pf1/schema";
import sampleCharacterJson from "../data/sample-character.json";
import { createEmptyDoc } from "../model/doc.js";
import { migrateDoc } from "../model/migrations.js";
import { localId } from "../model/ids.js";
import { parseImportedDoc } from "../model/importCharacter.js";
import { isWorthMoving } from "../model/legacyHost.js";
import { stampLocalSave } from "../state/deviceName.js";

/**
 * The server version this device last agreed with for a character: the
 * common ancestor that tells "only I edited" apart from "we both edited".
 * Kept out of `CharacterDoc` because it's per-device, never per-document.
 */
export interface SyncStateRow {
  id: string;
  syncedVersion: number;
}

class CharacterDb extends Dexie {
  characters!: Table<CharacterDoc, string>;
  syncState!: Table<SyncStateRow, string>;

  constructor() {
    super("pf1-tracker");
    this.version(1).stores({ characters: "id, updatedAt" });
    this.version(2).stores({ characters: "id, updatedAt", syncState: "id" });
  }
}

export const db = new CharacterDb();

/** Persist a document, bumping its sync metadata. Returns the saved doc. */
export async function saveCharacter(doc: CharacterDoc): Promise<CharacterDoc> {
  const next: CharacterDoc = {
    ...doc,
    version: doc.version + 1,
    updatedAt: new Date().toISOString(),
  };
  await db.characters.put(next);
  return next;
}

// Which character is "active" is recorded explicitly in localStorage (shared
// synchronously across same-origin tabs), not derived from `updatedAt`
// recency. Recency alone lets a tab that's merely autosaving edits to
// character A silently steal "active" status back from a tab that explicitly
// switched to character B. localStorage may be unavailable (private
// browsing, disabled storage) — treat that as "no explicit choice recorded"
// and fall back to recency.
const ACTIVE_ID_KEY = "pf1-tracker:activeCharacterId";

export function getStoredActiveId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ID_KEY);
  } catch {
    return null;
  }
}

function setStoredActiveId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_ID_KEY, id);
  } catch {
    // Storage unavailable — active-character tracking degrades to recency-only.
  }
}

/** Mark a document as the explicitly active one, then return it unchanged. */
function rememberActive(doc: CharacterDoc): CharacterDoc {
  setStoredActiveId(doc.id);
  return doc;
}

/** Id of the bundled sample character; its identity, never its name, marks it as the original. */
export const SAMPLE_ID: string = sampleCharacterJson.id;

export interface LoadedActive {
  doc: CharacterDoc;
  /** The store was empty when this load began: nobody has used this browser yet. */
  firstVisit: boolean;
}

// Concurrent calls (e.g. React StrictMode's mount→unmount→remount double-invoke
// of the load effect) would otherwise race the read-then-create below and each
// create their own blank character. Share one in-flight promise so a second
// caller awaits the first instead of creating a duplicate.
let activeLoadPromise: Promise<LoadedActive> | null = null;

/** Load the most-recently-updated document, creating one if the store is empty. */
export async function loadActive(): Promise<LoadedActive> {
  if (!activeLoadPromise) {
    activeLoadPromise = (async () => {
      const firstVisit = (await db.characters.count()) === 0;
      const storedId = getStoredActiveId();
      const stored = storedId ? await db.characters.get(storedId) : undefined;
      const active = stored
        ? rememberActive(migrateDoc(stored))
        : await (async () => {
            const existing = await db.characters.orderBy("updatedAt").last();
            return existing ? rememberActive(migrateDoc(existing)) : createCharacter();
          })();
      // Runs after `active` is resolved so the sample can't be mistaken for the
      // most-recently-updated document above; never touches the active-id pointer.
      await ensureSampleCharacterSeeded(firstVisit);
      return { doc: active, firstVisit };
    })().finally(() => {
      activeLoadPromise = null;
    });
  }
  return activeLoadPromise;
}

export async function loadOrCreateActive(): Promise<CharacterDoc> {
  return (await loadActive()).doc;
}

/**
 * Seed the bundled sample into a store that had no characters, so a player who
 * deleted it isn't handed it back while they have others. A stored copy still
 * exactly as shipped (`version` starts at `1` and only real edits through
 * `update()`/`undoLast()` bump it) is refreshed, so a fix to the bundled sample
 * reaches sessions that seeded an earlier copy without clobbering a player's
 * own changes to theirs.
 */
async function ensureSampleCharacterSeeded(storeWasEmpty: boolean): Promise<void> {
  const existing = await db.characters.get(SAMPLE_ID);
  if (existing ? existing.version > 1 : !storeWasEmpty) return;
  await db.characters.put(parseImportedDoc(sampleCharacterJson));
}

/** Lightweight summary for the character switcher — avoids shipping full docs around. */
export interface CharacterSummary {
  id: string;
  name: string;
  updatedAt: string;
}

/** List all saved characters, most-recently-active first. */
export async function listCharacters(): Promise<CharacterSummary[]> {
  const all = await db.characters.orderBy("updatedAt").reverse().toArray();
  return all.map((doc) => ({
    id: doc.id,
    name: doc.identity.name,
    updatedAt: doc.updatedAt,
  }));
}

/**
 * The player's own characters as stored, unmigrated, for carrying to the app's
 * new address: the receiving side migrates them as it would a file import.
 */
export async function charactersToMove(): Promise<CharacterDoc[]> {
  const all = await db.characters.orderBy("updatedAt").reverse().toArray();
  return all.filter((doc) => isWorthMoving(doc, SAMPLE_ID));
}

/**
 * Envelope-only `{ id, version, syncedVersion }` for every locally-stored
 * character (sync — `src/sync/backgroundSync.ts`'s open-sync pass
 * compares these against the server's list without needing to read/parse
 * every full document).
 */
export async function listVersions(): Promise<
  { id: string; version: number; syncedVersion?: number }[]
> {
  const [all, synced] = await Promise.all([db.characters.toArray(), db.syncState.toArray()]);
  const syncedById = new Map(synced.map((row) => [row.id, row.syncedVersion]));
  return all.map((doc) => {
    const syncedVersion = syncedById.get(doc.id);
    return syncedVersion === undefined
      ? { id: doc.id, version: doc.version }
      : { id: doc.id, version: doc.version, syncedVersion };
  });
}

/** Load a specific saved character by id and mark it active (bumps `updatedAt`). */
export async function loadCharacter(id: string): Promise<CharacterDoc> {
  const doc = await db.characters.get(id);
  if (!doc) throw new Error(`No saved character with id ${id}`);
  const next = stampLocalSave(migrateDoc(doc));
  await db.characters.put(next);
  return rememberActive(next);
}

/** Create a brand-new blank character and make it active. */
export async function createCharacter(): Promise<CharacterDoc> {
  const fresh = createEmptyDoc(localId());
  await db.characters.put(fresh);
  return rememberActive(fresh);
}

/**
 * Import a document exported from this app. Overwrites an existing character
 * if `doc.id` matches one already stored (re-importing the same export
 * updates it in place) and inserts it as a new character otherwise. Becomes
 * the active character either way.
 */
export async function importCharacter(doc: CharacterDoc): Promise<CharacterDoc> {
  const next = stampLocalSave(doc);
  await db.characters.put(next);
  return rememberActive(next);
}

/**
 * Insert characters carried over from the app's old address
 * (`model/legacyHost.ts`). Unlike {@link importCharacter} this never
 * overwrites the player's own work: a character already here was either moved
 * before, and may have been edited since, or arrived through sync, and either
 * way the copy already here wins. The one exception is a copy the app made on
 * its own, which is how an edited sample character gets past the pristine one
 * seeded on first load. Returns the ids actually added. `activeId` becomes
 * active only if it was one of them.
 */
export async function addMovedCharacters(
  docs: readonly CharacterDoc[],
  activeId: string | null,
): Promise<string[]> {
  const added = await db.transaction("rw", db.characters, async () => {
    const existing = await db.characters.bulkGet(docs.map((d) => d.id));
    const fresh = docs.filter((_, i) => {
      const here = existing[i];
      return here === undefined || !isWorthMoving(here, SAMPLE_ID);
    });
    await db.characters.bulkPut(fresh.map((d) => stampLocalSave(d)));
    return fresh.map((d) => d.id);
  });
  if (activeId && added.includes(activeId)) setStoredActiveId(activeId);
  return added;
}

/** Wipe every saved character and start over with one fresh blank doc. */
export async function resetAllCharacters(): Promise<CharacterDoc> {
  await Promise.all([db.characters.clear(), db.syncState.clear()]);
  return createCharacter();
}

/**
 * Delete a single saved character. The next most-recently-active remaining
 * character becomes active, or a fresh blank one if none remain.
 */
export async function deleteCharacter(id: string): Promise<CharacterDoc> {
  await Promise.all([db.characters.delete(id), db.syncState.delete(id)]);
  return loadOrCreateActive();
}
