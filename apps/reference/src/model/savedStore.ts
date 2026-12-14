/**
 * Device-local saved lookups: favorites and recent opens, plus the named
 * collections that build on the same record. A ref carries the canonical route
 * identity (collection slug, entry id, section anchor, or summon configuration)
 * and a save-time label; it never carries page content or tracker state.
 *
 * One localStorage key holds everything. The record is small (refs are a few
 * dozen bytes each), so it stays out of the shard loader and off the server.
 */

import { detailHref, summonHref, type SummonRouteParams } from "../hooks/useHashRoute.js";
import { COLLECTION_BADGE, isCollectionId, type CollectionId } from "../shared/collections.js";
import type { IndexEntry, RefIndex } from "../shared/indexCodec.js";
import { statblockTemplate } from "./adjust/templates.js";
import { evolutionBySlug } from "./evolutions.js";
import { EMPTY_FILTER } from "./search.js";
import { rowKey } from "./searchHistory.js";
import { searchHref } from "./searchUrl.js";

export interface SavedEntryRef {
  kind: "entry";
  collection: CollectionId;
  /** The generator's slug, not a display name. */
  id: string;
  /** `?s=` anchor when the saved lookup is a section inside the page. */
  section?: string;
  /** Name at save time, the fallback when the id no longer resolves. */
  label?: string;
}

export interface SavedSummonRef {
  kind: "summon";
  spell?: "sm" | "sna";
  level?: number;
  params: SummonRouteParams;
  label: string;
}

export type SavedRef = SavedEntryRef | SavedSummonRef;

export interface SavedCollection {
  id: string;
  name: string;
  entries: SavedRef[];
  createdAt: number;
}

export interface SavedData {
  version: 1;
  favorites: SavedRef[];
  recents: SavedRef[];
  collections: SavedCollection[];
}

export const SAVED_STORAGE_KEY = "lm:reference:saved";
export const SAVED_CORRUPT_KEY = "lm:reference:saved:corrupt";

export const FAVORITES_LIMIT = 500;
export const RECENTS_LIMIT = 40;
export const COLLECTIONS_LIMIT = 50;
export const COLLECTION_ENTRIES_LIMIT = 200;
export const COLLECTION_NAME_LIMIT = 60;
export const TOTAL_REFS_LIMIT = 2_000;
export const SAVED_BYTES_LIMIT = 1_000_000;

/** Marks a saved-lists backup file; an unknown format is rejected, not guessed at. */
export const BACKUP_FORMAT = "ledgermain-reference-saved";

export const EMPTY_SAVED: SavedData = {
  version: 1,
  favorites: [],
  recents: [],
  collections: [],
};

/** Stable identity of a ref: what makes two saves the same lookup. */
export function refKey(ref: SavedRef): string {
  if (ref.kind === "entry") {
    const section = ref.section === undefined ? "" : `#${encodeURIComponent(ref.section)}`;
    return `entry/${ref.collection}/${encodeURIComponent(ref.id)}${section}`;
  }
  return `summon/${JSON.stringify([
    ref.spell ?? "",
    ref.level ?? 0,
    unique(ref.params.feats).sort(),
    ref.params.template ?? "",
    ref.params.creature ?? "",
    ref.params.cl ?? 0,
    unique(ref.params.evo).sort(),
  ])}`;
}

/** The route a saved ref opens; the same builders every link in the site uses. */
export function refHref(ref: SavedRef): string {
  if (ref.kind === "entry") return detailHref(ref.collection, ref.id, ref.section);
  return summonHref(ref.spell, ref.level, ref.params);
}

/** The route a named collection opens; its id is opaque and never carries content. */
export function collectionHref(id: string): string {
  return `#/saved/${encodeURIComponent(id)}`;
}

/** A saved ref's display name, falling back to its id or a route summary. */
export function refLabel(ref: SavedRef): string {
  if (ref.kind === "entry") {
    const label = ref.label?.trim();
    return label ? label : ref.id;
  }
  const label = ref.label.trim();
  if (label) return label;
  const spell =
    ref.spell === "sna" ? "Summon Nature's Ally" : ref.spell === "sm" ? "Summon Monster" : "Summon";
  return ref.level === undefined ? spell : `${spell} ${roman(ref.level)}`;
}

/** Build an entry ref, using the indexed section title as its fallback label when one exists. */
export function savedEntryRef(
  index: RefIndex,
  collection: CollectionId,
  id: string,
  section: string | undefined,
  fallbackName: string,
): SavedEntryRef {
  const row = entryLookup(index).get(entryRowKey(collection, id, section));
  return {
    kind: "entry",
    collection,
    id,
    ...(section === undefined ? {} : { section }),
    label: row?.name ?? fallbackName,
  };
}

/** Build a summon ref from the effective configuration the page is showing. */
export function savedSummonRef(
  spell: "sm" | "sna",
  level: number,
  params: SummonRouteParams,
  label: string,
): SavedSummonRef {
  return {
    kind: "summon",
    spell,
    level,
    params: { ...params, feats: unique(params.feats), evo: unique(params.evo) },
    label,
  };
}

export function isSaved(data: SavedData, ref: SavedRef): boolean {
  const key = refKey(ref);
  return data.favorites.some((favorite) => refKey(favorite) === key);
}

export function totalRefs(data: SavedData): number {
  let total = data.favorites.length + data.recents.length;
  for (const collection of data.collections) total += collection.entries.length;
  return total;
}

/**
 * Sets rather than toggles: a button rendered before another tab's write still
 * does what it showed, instead of undoing that tab's change.
 */
export function setFavorite(
  data: SavedData,
  ref: SavedRef,
  saved: boolean,
): { data: SavedData; result: "added" | "removed" | "unchanged" | "full" } {
  const key = refKey(ref);
  if (data.favorites.some((favorite) => refKey(favorite) === key) === saved) {
    return { data, result: "unchanged" };
  }
  if (!saved) {
    return {
      data: { ...data, favorites: data.favorites.filter((favorite) => refKey(favorite) !== key) },
      result: "removed",
    };
  }
  if (data.favorites.length >= FAVORITES_LIMIT || totalRefs(data) >= TOTAL_REFS_LIMIT) {
    return { data, result: "full" };
  }
  const next = { ...data, favorites: [ref, ...data.favorites] };
  if (savedBytes(next) > SAVED_BYTES_LIMIT) return { data, result: "full" };
  return { data: next, result: "added" };
}

export function removeFavorite(data: SavedData, key: string): SavedData {
  return { ...data, favorites: data.favorites.filter((ref) => refKey(ref) !== key) };
}

export function removeRecent(data: SavedData, key: string): SavedData {
  return { ...data, recents: data.recents.filter((ref) => refKey(ref) !== key) };
}

export function clearRecents(data: SavedData): SavedData {
  return data.recents.length === 0 ? data : { ...data, recents: [] };
}

/**
 * Newest first, one per key, bounded by the recent cap. Recents may be evicted
 * to make room; favorites and collections never are, so a record with no recent
 * space simply keeps the old recents.
 */
export function recordRecent(data: SavedData, ref: SavedRef): SavedData {
  const key = refKey(ref);
  const recents = [ref, ...data.recents.filter((recent) => refKey(recent) !== key)].slice(
    0,
    RECENTS_LIMIT,
  );
  let next: SavedData = { ...data, recents };
  const overflow = totalRefs(next) - TOTAL_REFS_LIMIT;
  if (overflow > 0) {
    if (overflow >= next.recents.length) return data;
    next = { ...next, recents: next.recents.slice(0, next.recents.length - overflow) };
  }
  while (next.recents.length > 0 && savedBytes(next) > SAVED_BYTES_LIMIT) {
    next = { ...next, recents: next.recents.slice(0, -1) };
  }
  return savedBytes(next) > SAVED_BYTES_LIMIT ? data : next;
}

/** The saved record's size as the browser stores it: UTF-8 bytes of its JSON. */
export function savedBytes(data: SavedData): number {
  return new TextEncoder().encode(encodeSaved(data)).length;
}

export function encodeSaved(data: SavedData): string {
  return JSON.stringify(data);
}

/** A tolerant decoder: an unusable record is quarantined, individual bad refs drop. */
export function decodeSaved(raw: string | null): { data: SavedData; corrupt: boolean } {
  if (raw === null) return { data: EMPTY_SAVED, corrupt: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: EMPTY_SAVED, corrupt: true };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { data: EMPTY_SAVED, corrupt: true };
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) return { data: EMPTY_SAVED, corrupt: true };
  return {
    data: {
      version: 1,
      favorites: decodeRefs(record.favorites),
      // A record written under a larger recent cap still reads, trimmed.
      recents: decodeRefs(record.recents).slice(0, RECENTS_LIMIT),
      collections: decodeCollections(record.collections),
    },
    corrupt: false,
  };
}

export interface SavedStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Read the record, quarantining anything unparseable or from an unknown version
 * under `lm:reference:saved:corrupt` before returning an empty one. Quarantine
 * is best effort: blocked storage still yields a usable empty record.
 */
export function readSaved(storage: SavedStorage | null, raw?: string | null): SavedData {
  if (storage === null) return EMPTY_SAVED;
  try {
    if (raw === undefined) raw = storage.getItem(SAVED_STORAGE_KEY);
  } catch {
    return EMPTY_SAVED;
  }
  const decoded = decodeSaved(raw);
  if (decoded.corrupt && raw !== null) {
    try {
      storage.setItem(SAVED_CORRUPT_KEY, raw);
      storage.removeItem(SAVED_STORAGE_KEY);
    } catch {
      // Quarantine is a courtesy; the empty record is what matters.
    }
  }
  return decoded.data;
}

/** Return the exact payload written; null means it could not be persisted. */
export function writeSaved(data: SavedData, storage: SavedStorage | null): string | null {
  if (storage === null) return null;
  try {
    const raw = encodeSaved(data);
    storage.setItem(SAVED_STORAGE_KEY, raw);
    return raw;
  } catch {
    return null;
  }
}

export function findCollection(data: SavedData, id: string): SavedCollection | undefined {
  return data.collections.find((collection) => collection.id === id);
}

function validName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed.length > COLLECTION_NAME_LIMIT) return null;
  return trimmed;
}

export function createCollection(
  data: SavedData,
  id: string,
  name: string,
  createdAt: number,
  initialRef?: SavedRef,
): { data: SavedData; result: "created" | "invalid" | "full" | "duplicate" } {
  const trimmed = validName(name);
  if (id === "" || trimmed === null) return { data, result: "invalid" };
  if (data.collections.some((collection) => collection.id === id)) {
    return { data, result: "duplicate" };
  }
  if (data.collections.length >= COLLECTIONS_LIMIT) return { data, result: "full" };
  if (initialRef !== undefined && totalRefs(data) >= TOTAL_REFS_LIMIT) {
    return { data, result: "full" };
  }
  const next: SavedData = {
    ...data,
    collections: [
      ...data.collections,
      {
        id,
        name: trimmed,
        entries: initialRef === undefined ? [] : [initialRef],
        createdAt,
      },
    ],
  };
  if (savedBytes(next) > SAVED_BYTES_LIMIT) return { data, result: "full" };
  return { data: next, result: "created" };
}

export function renameCollection(
  data: SavedData,
  id: string,
  name: string,
): { data: SavedData; result: "renamed" | "invalid" | "missing" | "full" } {
  const trimmed = validName(name);
  if (trimmed === null) return { data, result: "invalid" };
  const current = findCollection(data, id);
  if (current === undefined) return { data, result: "missing" };
  if (current.name === trimmed) return { data, result: "renamed" };
  const next: SavedData = {
    ...data,
    collections: data.collections.map((collection) =>
      collection.id === id ? { ...collection, name: trimmed } : collection,
    ),
  };
  if (savedBytes(next) > SAVED_BYTES_LIMIT) return { data, result: "full" };
  return { data: next, result: "renamed" };
}

export function deleteCollection(data: SavedData, id: string): SavedData {
  if (!data.collections.some((collection) => collection.id === id)) return data;
  return { ...data, collections: data.collections.filter((collection) => collection.id !== id) };
}

/**
 * Put a ref in a collection or take it out. One ref may sit in any number of
 * collections, once each. Setting the state it already has changes nothing,
 * so a checkbox rendered before another tab's write cannot undo that write.
 */
export function setCollectionEntry(
  data: SavedData,
  collectionId: string,
  ref: SavedRef,
  included: boolean,
): {
  data: SavedData;
  result: "added" | "removed" | "unchanged" | "missing" | "full" | "lists-full";
} {
  const collection = findCollection(data, collectionId);
  if (collection === undefined) return { data, result: "missing" };
  const key = refKey(ref);
  if (collection.entries.some((entry) => refKey(entry) === key) === included) {
    return { data, result: "unchanged" };
  }
  if (!included) {
    return {
      data: {
        ...data,
        collections: data.collections.map((current) =>
          current.id === collectionId
            ? { ...current, entries: current.entries.filter((entry) => refKey(entry) !== key) }
            : current,
        ),
      },
      result: "removed",
    };
  }
  if (collection.entries.length >= COLLECTION_ENTRIES_LIMIT) return { data, result: "full" };
  if (totalRefs(data) >= TOTAL_REFS_LIMIT) return { data, result: "lists-full" };
  const next: SavedData = {
    ...data,
    collections: data.collections.map((current) =>
      current.id === collectionId ? { ...current, entries: [...current.entries, ref] } : current,
    ),
  };
  if (savedBytes(next) > SAVED_BYTES_LIMIT) return { data, result: "lists-full" };
  return { data: next, result: "added" };
}

export function removeCollectionEntry(
  data: SavedData,
  collectionId: string,
  key: string,
): SavedData {
  const collection = findCollection(data, collectionId);
  if (collection === undefined || !collection.entries.some((entry) => refKey(entry) === key)) {
    return data;
  }
  return {
    ...data,
    collections: data.collections.map((current) =>
      current.id === collectionId
        ? { ...current, entries: current.entries.filter((entry) => refKey(entry) !== key) }
        : current,
    ),
  };
}

/** Move one entry one slot; a move past either end leaves the order alone. */
export function moveCollectionEntry(
  data: SavedData,
  collectionId: string,
  key: string,
  direction: -1 | 1,
): { data: SavedData; moved: boolean; index: number } {
  const collection = findCollection(data, collectionId);
  if (collection === undefined) return { data, moved: false, index: -1 };
  const index = collection.entries.findIndex((entry) => refKey(entry) === key);
  if (index === -1) return { data, moved: false, index: -1 };
  const target = index + direction;
  if (target < 0 || target >= collection.entries.length) {
    return { data, moved: false, index };
  }
  const entries = [...collection.entries];
  [entries[index], entries[target]] = [entries[target]!, entries[index]!];
  return {
    data: {
      ...data,
      collections: data.collections.map((current) =>
        current.id === collectionId ? { ...current, entries } : current,
      ),
    },
    moved: true,
    index: target,
  };
}

export interface SavedBackup {
  format: typeof BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  favorites: SavedRef[];
  recents: SavedRef[];
  collections: SavedCollection[];
}

/** The backup file body. Pretty-printed so a reader can inspect what they are about to import. */
export function encodeSavedBackup(data: SavedData, exportedAt: number): string {
  const backup: SavedBackup = {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: new Date(exportedAt).toISOString(),
    favorites: data.favorites,
    recents: data.recents,
    collections: data.collections,
  };
  return JSON.stringify(backup, null, 2);
}

export type DecodedBackup = { ok: true; data: SavedData } | { ok: false; error: string };

const NOT_A_BACKUP = "That file is not a saved lists backup.";
const WRONG_VERSION = "That backup comes from a different version of the site.";

/** A strict envelope: the three lists must be there, though individual bad refs still drop. */
export function decodeSavedBackup(raw: string): DecodedBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: NOT_A_BACKUP };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: NOT_A_BACKUP };
  }
  const record = parsed as Record<string, unknown>;
  if (record.format !== BACKUP_FORMAT) return { ok: false, error: NOT_A_BACKUP };
  if (record.version !== 1) return { ok: false, error: WRONG_VERSION };
  if (
    !Array.isArray(record.favorites) ||
    !Array.isArray(record.recents) ||
    !Array.isArray(record.collections)
  ) {
    return { ok: false, error: NOT_A_BACKUP };
  }
  return {
    ok: true,
    data: {
      version: 1,
      favorites: decodeRefs(record.favorites),
      recents: decodeRefs(record.recents),
      collections: decodeCollections(record.collections),
    },
  };
}

export interface SavedMergeSummary {
  favorites: number;
  recents: number;
  collections: number;
  entries: number;
  /** Refs left out because a count or size cap was reached. */
  skipped: number;
  /** Whole collections left out for the same reason. */
  skippedCollections: number;
}

/**
 * Combine another device's lists with this one's: refs dedupe by `refKey`,
 * collections always come across as collections, and an id already in use gets
 * a suffix so two devices' "Tonight" both survive.
 */
export function mergeSaved(
  current: SavedData,
  incoming: SavedData,
): { data: SavedData; summary: SavedMergeSummary } {
  const summary: SavedMergeSummary = {
    favorites: 0,
    recents: 0,
    collections: 0,
    entries: 0,
    skipped: 0,
    skippedCollections: 0,
  };
  const favorites = [...current.favorites];
  const recents = [...current.recents];
  const collections = [...current.collections];
  let bytes = savedBytes(current);
  let total = favorites.length + recents.length;
  for (const collection of current.collections) total += collection.entries.length;
  const favoriteKeys = new Set(current.favorites.map(refKey));
  for (const ref of incoming.favorites) {
    const key = refKey(ref);
    if (favoriteKeys.has(key)) continue;
    if (favorites.length >= FAVORITES_LIMIT || total >= TOTAL_REFS_LIMIT) {
      summary.skipped += 1;
      continue;
    }
    const delta = jsonBytes(ref) + (favorites.length === 0 ? 0 : 1);
    if (bytes + delta > SAVED_BYTES_LIMIT) {
      summary.skipped += 1;
      continue;
    }
    favoriteKeys.add(key);
    favorites.push(ref);
    bytes += delta;
    total += 1;
    summary.favorites += 1;
  }

  const recentKeys = new Set(current.recents.map(refKey));
  for (const ref of incoming.recents) {
    const key = refKey(ref);
    if (recentKeys.has(key)) continue;
    if (recents.length >= RECENTS_LIMIT || total >= TOTAL_REFS_LIMIT) {
      summary.skipped += 1;
      continue;
    }
    const delta = jsonBytes(ref) + (recents.length === 0 ? 0 : 1);
    if (bytes + delta > SAVED_BYTES_LIMIT) {
      summary.skipped += 1;
      continue;
    }
    recentKeys.add(key);
    recents.push(ref);
    bytes += delta;
    total += 1;
    summary.recents += 1;
  }

  const ids = new Set(current.collections.map((collection) => collection.id));

  // Reserve every non-colliding incoming id first, so the suffix freed for one
  // collection cannot be handed to another incoming one.
  const rekeyed = new Map<string, string>();
  for (const source of incoming.collections) {
    if (ids.has(source.id)) continue;
    rekeyed.set(source.id, source.id);
    ids.add(source.id);
  }
  for (const source of incoming.collections) {
    if (rekeyed.has(source.id)) continue;
    const id = freeCollectionId(ids, source.id);
    rekeyed.set(source.id, id);
    ids.add(id);
  }

  for (const source of incoming.collections) {
    if (collections.length >= COLLECTIONS_LIMIT) {
      summary.skippedCollections += 1;
      summary.skipped += source.entries.length;
      continue;
    }
    const entries: SavedRef[] = [];
    const collection: SavedCollection = {
      id: rekeyed.get(source.id)!,
      name: source.name,
      entries,
      createdAt: source.createdAt,
    };
    const shellDelta = jsonBytes(collection) + (collections.length === 0 ? 0 : 1);
    if (bytes + shellDelta > SAVED_BYTES_LIMIT) {
      summary.skippedCollections += 1;
      summary.skipped += source.entries.length;
      continue;
    }
    collections.push(collection);
    bytes += shellDelta;
    summary.collections += 1;
    const seen = new Set<string>();
    for (const ref of source.entries) {
      const key = refKey(ref);
      if (seen.has(key)) continue;
      if (entries.length >= COLLECTION_ENTRIES_LIMIT || total >= TOTAL_REFS_LIMIT) {
        summary.skipped += 1;
        continue;
      }
      const delta = jsonBytes(ref) + (entries.length === 0 ? 0 : 1);
      if (bytes + delta > SAVED_BYTES_LIMIT) {
        summary.skipped += 1;
        continue;
      }
      seen.add(key);
      entries.push(ref);
      bytes += delta;
      total += 1;
      summary.entries += 1;
    }
  }

  return { data: { version: 1, favorites, recents, collections }, summary };
}

/**
 * The exact UTF-8 bytes JSON.stringify writes for one value, so an import can
 * admit items against a running total instead of re-serializing the whole
 * record for every candidate.
 */
function jsonBytes(value: unknown): number {
  const text = JSON.stringify(value) ?? "";
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function freeCollectionId(taken: ReadonlySet<string>, base: string): string {
  const root = base === "" ? "collection" : base;
  if (!taken.has(root)) return root;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${root}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export interface SavedResolution {
  name: string;
  href: string;
  badge: string;
  /** A quieter second line: the page a section belongs to, or a summon's configuration. */
  context?: string;
  missing: boolean;
  /** A search for the label, offered instead of a dead link. */
  searchHref?: string;
}

/** Resolve a saved ref against the loaded index, tolerating renamed and missing entries. */
export function resolveSavedRef(index: RefIndex, ref: SavedRef): SavedResolution {
  const badge = ref.kind === "entry" ? COLLECTION_BADGE[ref.collection] : "Summon";
  if (ref.kind === "summon") {
    const context = summonContext(ref);
    return {
      name: refLabel(ref),
      href: refHref(ref),
      badge,
      missing: false,
      ...(context === undefined ? {} : { context }),
    };
  }

  const section = ref.section ?? "";
  const lookup = entryLookup(index);
  const row = lookup.get(entryRowKey(ref.collection, ref.id, section));
  if (row) {
    const page =
      section === "" ? undefined : lookup.get(entryRowKey(ref.collection, ref.id, undefined));
    return {
      name: row.name,
      href: refHref(ref),
      badge,
      missing: false,
      ...(page && page.name !== row.name ? { context: page.name } : {}),
    };
  }

  const page =
    section === "" ? undefined : lookup.get(entryRowKey(ref.collection, ref.id, undefined));
  if (page) {
    // The generator drops some valid sections from the index (generic titles,
    // same-name-as-page, inherited options); DetailPage still scrolls an
    // unknown `?s=` to the stamped element, so keep the anchor and the label.
    const savedLabel = ref.label?.trim();
    return {
      name: savedLabel ? savedLabel : page.name,
      href: refHref(ref),
      badge,
      context: page.name,
      missing: false,
    };
  }

  const name = refLabel(ref);
  return {
    name,
    href: refHref(ref),
    badge,
    missing: true,
    searchHref: searchHref({ ...EMPTY_FILTER, query: name }),
  };
}

function entryRowKey(collection: CollectionId, id: string, section: string | undefined): string {
  return rowKey({ collection, id, ...(section === undefined ? {} : { anchor: section }) });
}

const lookups = new WeakMap<RefIndex, Map<string, IndexEntry>>();

function entryLookup(index: RefIndex): Map<string, IndexEntry> {
  let lookup = lookups.get(index);
  if (lookup === undefined) {
    lookup = new Map(index.entries.map((entry) => [rowKey(entry), entry]));
    lookups.set(index, lookup);
  }
  return lookup;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

function roman(level: number): string {
  return ROMAN[level - 1] ?? String(level);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** Lone surrogates make encodeURIComponent throw, so they can never ride in a route. */
function isWellFormed(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function routeString(value: unknown): string | null {
  return typeof value === "string" && value !== "" && isWellFormed(value) ? value : null;
}

function decodeRefs(value: unknown): SavedRef[] {
  if (!Array.isArray(value)) return [];
  const refs: SavedRef[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const ref = decodeRef(item);
    if (ref === null) continue;
    const key = refKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

function decodeRef(value: unknown): SavedRef | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === "entry") return decodeEntryRef(record);
  if (record.kind === "summon") return decodeSummonRef(record);
  return null;
}

function decodeEntryRef(value: Record<string, unknown>): SavedEntryRef | null {
  if (typeof value.collection !== "string" || !isCollectionId(value.collection)) return null;
  const id = routeString(value.id);
  if (id === null) return null;
  const section = optionalString(value.section);
  if (section !== undefined && !isWellFormed(section)) return null;
  const label = optionalString(value.label);
  return {
    kind: "entry",
    collection: value.collection,
    id,
    ...(section === undefined ? {} : { section }),
    ...(label === undefined ? {} : { label }),
  };
}

function decodeSummonRef(value: Record<string, unknown>): SavedSummonRef | null {
  const spell = value.spell === "sm" || value.spell === "sna" ? value.spell : undefined;
  const level =
    typeof value.level === "number" &&
    Number.isInteger(value.level) &&
    value.level >= 1 &&
    value.level <= 9
      ? value.level
      : undefined;
  // A level with no spell cannot round-trip through summonHref.
  if (level !== undefined && spell === undefined) return null;
  const params = decodeSummonParams(value.params);
  const label = optionalString(value.label) ?? summonFallbackLabel(spell, level);
  return { kind: "summon", spell, level, params, label };
}

function decodeSummonParams(value: unknown): SummonRouteParams {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { feats: [], evo: [] };
  }
  const record = value as Record<string, unknown>;
  return {
    feats: unique(
      Array.isArray(record.feats)
        ? record.feats.filter((v): v is string => typeof v === "string" && v !== "")
        : [],
    ),
    template: optionalString(record.template),
    creature: optionalString(record.creature),
    cl:
      typeof record.cl === "number" &&
      Number.isInteger(record.cl) &&
      record.cl >= 1 &&
      record.cl <= 40
        ? record.cl
        : undefined,
    evo: unique(
      Array.isArray(record.evo)
        ? record.evo.filter((v): v is string => typeof v === "string" && v !== "")
        : [],
    ),
  };
}

function decodeCollections(value: unknown): SavedCollection[] {
  if (!Array.isArray(value)) return [];
  const collections: SavedCollection[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const id = routeString(record.id);
    if (id === null || ids.has(id)) continue;
    if (typeof record.name !== "string" || record.name.trim() === "") continue;
    ids.add(id);
    collections.push({
      id,
      name: record.name,
      entries: decodeRefs(record.entries),
      createdAt:
        typeof record.createdAt === "number" && Number.isFinite(record.createdAt)
          ? record.createdAt
          : 0,
    });
  }
  return collections;
}

function summonFallbackLabel(spell: "sm" | "sna" | undefined, level: number | undefined): string {
  const name =
    spell === "sna" ? "Summon Nature's Ally" : spell === "sm" ? "Summon Monster" : "Summon";
  return level === undefined ? name : `${name} ${roman(level)}`;
}

/** A saved summon's configuration in words: what distinguishes two saves of the same creature. */
function summonContext(ref: SavedSummonRef): string | undefined {
  const parts: string[] = [];
  if (ref.params.cl !== undefined) parts.push(`CL ${ref.params.cl}`);
  if (ref.params.template !== undefined) {
    parts.push(statblockTemplate(ref.params.template)?.label ?? humanizeSlug(ref.params.template));
  }
  for (const feat of ref.params.feats) {
    parts.push(statblockTemplate(feat)?.label ?? humanizeSlug(feat));
  }
  for (const evo of ref.params.evo) {
    parts.push(evolutionBySlug(evo)?.name ?? humanizeSlug(evo));
  }
  return parts.length === 0 ? undefined : parts.join(" · ");
}

/** "summon-nature-s-ally" reads as "Summon Nature's Ally"; unknown slugs still beat raw ids. */
function humanizeSlug(slug: string): string {
  const words = slug.replace(/-s-/g, "'s ").replace(/-/g, " ");
  return words.replace(
    /(^|\s)([a-z])/g,
    (_match: string, space: string, letter: string) => `${space}${letter.toUpperCase()}`,
  );
}
