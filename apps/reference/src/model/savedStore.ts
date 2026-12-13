/**
 * Device-local saved lookups: favorites and recent opens, plus the named
 * collections that build on the same record. A ref carries the canonical route
 * identity (collection slug, entry id, section anchor, or summon configuration)
 * and a save-time label; it never carries page content or tracker state.
 *
 * One localStorage key holds everything. The record is small (refs are a few
 * dozen bytes each), so it stays out of the shard loader and off the server.
 * Collections are reserved here (`collections: []`) so the saved-lists feature
 * can grow without a version bump.
 */

import { detailHref, summonHref, type SummonRouteParams } from "../hooks/useHashRoute.js";
import { COLLECTION_BADGE, isCollectionId, type CollectionId } from "../shared/collections.js";
import type { IndexEntry, RefIndex } from "../shared/indexCodec.js";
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
export const TOTAL_REFS_LIMIT = 2_000;
export const SAVED_BYTES_LIMIT = 1_000_000;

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

export function toggleFavorite(
  data: SavedData,
  ref: SavedRef,
): { data: SavedData; result: "added" | "removed" | "full" } {
  const key = refKey(ref);
  if (data.favorites.some((favorite) => refKey(favorite) === key)) {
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
export function readSaved(storage: SavedStorage | null): SavedData {
  if (storage === null) return EMPTY_SAVED;
  let raw: string | null;
  try {
    raw = storage.getItem(SAVED_STORAGE_KEY);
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

/** Write the record; `false` means the caller keeps its session copy and says so once. */
export function writeSaved(data: SavedData, storage: SavedStorage | null): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(SAVED_STORAGE_KEY, encodeSaved(data));
    return true;
  } catch {
    return false;
  }
}

export interface SavedResolution {
  name: string;
  href: string;
  badge: string;
  /** A quieter second line: the page a section belongs to. */
  context?: string;
  missing: boolean;
  /** A search for the label, offered instead of a dead link. */
  searchHref?: string;
}

/** Resolve a saved ref against the loaded index, tolerating renamed and missing entries. */
export function resolveSavedRef(index: RefIndex, ref: SavedRef): SavedResolution {
  const badge = ref.kind === "entry" ? COLLECTION_BADGE[ref.collection] : "Summon";
  if (ref.kind === "summon") {
    return { name: refLabel(ref), href: refHref(ref), badge, missing: false };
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
    return {
      name: page.name,
      href: detailHref(ref.collection, ref.id),
      badge,
      context: "section not found",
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
  if (typeof value.id !== "string" || value.id === "") return null;
  const section = optionalString(value.section);
  const label = optionalString(value.label);
  return {
    kind: "entry",
    collection: value.collection,
    id: value.id,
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
    if (typeof record.id !== "string" || record.id === "" || ids.has(record.id)) continue;
    if (typeof record.name !== "string" || record.name.trim() === "") continue;
    ids.add(record.id);
    collections.push({
      id: record.id,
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
