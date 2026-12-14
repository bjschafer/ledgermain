/**
 * The wire format for `ref/index.json` — the site's single upfront download, so
 * every byte here is paid by every visitor before the first keystroke.
 *
 * Columnar rather than an array of objects: repeating `{"id":…,"name":…}` keys
 * ~8,000 times costs more than the data. The two low-cardinality columns
 * (collection code, spell level) are run-length encoded, which is nearly free
 * because the generator emits entries grouped by collection.
 *
 * Structured per-row data rides in one sparse `rowMeta` column of short strings.
 * A collection that grows a filterable dimension appends a field to its rows'
 * strings and a decoder case below; the column, the presence runs, and the
 * search path stay as they are. Spell fields hold stable ids (class tags), never
 * display text; monster fields pack ordinals and bits; gear fields pack the
 * price code with a collection's own facts (see `gearFacets.ts`); feat fields
 * carry the prerequisite feat ids and recorded minimums (see `featFacets.ts`);
 * class-option fields carry the owning class tags and a recorded level.
 */

import { type CollectionId, collectionAt, collectionCode } from "./collections.js";
import { decodeFeatMeta, encodeFeatMeta, type FeatPrereqFacts } from "./featFacets.js";

/** A decoded index row — everything a result list needs, and nothing more. */
export interface IndexEntry {
  id: string;
  name: string;
  collection: CollectionId;
  /** Pre-formatted one-line summary (see `facets.ts`). */
  facet: string;
  /** Spell level for spells; `-1` for every other collection. */
  level: number;
  /**
   * Set on a row that names a section inside its entry rather than the entry
   * itself (a rules page's "Use a Scroll" paragraph): the `data-section` id
   * the detail page scrolls to.
   */
  anchor?: string;
  /**
   * Spells only: every class that lists the spell, with its level there, in
   * `RefIndex.classTags` order. Absent when no class lists it (domain-only
   * spells), in which case `level` is the only level there is.
   */
  classLevels?: ClassLevel[];
  /** Packed school, casting units and save types. Absent when none are recorded. */
  spellBits?: number;
  /** Monsters only: packed CR, creature type, size and environment terms. Absent when none are recorded. */
  monsterBits?: number;
  /** Items only: packed price, magic flag and body slot. See `gearFacets.ts`. */
  itemBits?: number;
  /** Weapons only: packed price, proficiency and category. See `gearFacets.ts`. */
  weaponBits?: number;
  /** Armor only: packed price, slot and proficiency. See `gearFacets.ts`. */
  armorBits?: number;
  /** Feats only: structured prerequisites. Absent when none were parsed. */
  featPrereqs?: FeatPrereqFacts;
  /** Class options only: every class tag that can choose the option. */
  optionClasses?: string[];
  /** Class options only: the lowest class level the option or its powers records. */
  optionLevel?: number;
}

/** A spellcasting class tag (`summonerUnchained`) and the level it casts a spell at. */
export type ClassLevel = readonly [tag: string, level: number];

export interface IndexMeta {
  /** Foundry content core version, e.g. "13.351". */
  contentVersion: string;
  /** Pinned dataset version, e.g. "11.11+10b87c070c86". */
  dataVersion: string;
  generatedAt: string;
}

/** The decoded index: rows plus everything the client needs to reach a shard. */
export interface RefIndex {
  meta: IndexMeta;
  entries: IndexEntry[];
  /** Shard count per collection — the modulus for `bucketForId`. */
  buckets: Record<string, number>;
  /** Condition ladders (mildest → severest), mirrored so the client skips the engine. */
  ladders: string[][];
  /** Id of the rules contents page, which `#/rules` opens. */
  rulesRoot: string;
  /** The contents page's direct children, in book order: the front page's chapter list. */
  rulesChapters: string[];
  /** Spellcasting class tag -> name ("summonerUnchained" -> "Summoner (Unchained)"). */
  classNames: Record<string, string>;
  /** Every class tag a spell's `classLevels` can name, in the order the wire format numbers them. */
  classTags: string[];
}

/** The on-disk shape. Field names are short because they ship uncompressed keys. */
export interface EncodedIndex {
  v: 2;
  meta: IndexMeta;
  buckets: Record<string, number>;
  ladders: string[][];
  rulesRoot: string;
  rulesChapters: string[];
  classNames: Record<string, string>;
  classTags: string[];
  ids: string[];
  names: string[];
  facets: string[];
  /** Run-length encoded collection codes: `[value, runLength, value, runLength, …]`. */
  coll: number[];
  /** Run-length encoded spell levels, `-1` outside `spells`. */
  levels: number[];
  /**
   * Which rows carry an `anchor`, as gaps from the previous such row (the
   * first from -1), paired index-for-index with `anchors`. Gaps, because the
   * anchored rows sit together and absolute row numbers cost five digits each.
   */
  anchorGaps: number[];
  anchors: string[];
  /** Run-length encoded 0/1: which rows have a `rowMeta` string. */
  metaRuns: number[];
  /** One string per row flagged in `metaRuns`, in row order. */
  rowMeta: string[];
}

/** Largest level a spell class list can carry; one digit on the wire. */
const MAX_WIRE_LEVEL = 9;

/** Spell field 0: `<tag index, base 36><level>` per class, comma-separated. */
function encodeClassLevels(levels: readonly ClassLevel[], tagIndex: Map<string, number>): string {
  return levels
    .map(([tag, level]) => {
      const at = tagIndex.get(tag);
      if (at === undefined) throw new Error(`class tag "${tag}" is missing from classTags`);
      if (!Number.isInteger(level) || level < 0 || level > MAX_WIRE_LEVEL) {
        throw new Error(`spell level ${level} for "${tag}" does not fit the wire format`);
      }
      return `${at.toString(36)}${level}`;
    })
    .join(",");
}

function decodeClassLevels(field: string, tags: readonly string[]): ClassLevel[] {
  const levels: ClassLevel[] = [];
  for (const part of field.split(",")) {
    const tag = tags[Number.parseInt(part.slice(0, -1), 36)];
    const level = Number.parseInt(part.slice(-1), 10);
    if (tag !== undefined && Number.isInteger(level)) levels.push([tag, level]);
  }
  return levels;
}

/** The row's metadata string, or `null` for a row that carries none. */
function encodeRowMeta(entry: IndexEntry, tagIndex: Map<string, number>): string | null {
  if (entry.collection === "spells") {
    const levels = entry.classLevels?.length ? encodeClassLevels(entry.classLevels, tagIndex) : "";
    return entry.spellBits ? `${levels};${entry.spellBits.toString(36)}` : levels || null;
  }
  if (entry.collection === "monsters") {
    return entry.monsterBits ? entry.monsterBits.toString(36) : null;
  }
  if (entry.collection === "items") {
    return entry.itemBits ? entry.itemBits.toString(36) : null;
  }
  if (entry.collection === "weapons") {
    return entry.weaponBits ? entry.weaponBits.toString(36) : null;
  }
  if (entry.collection === "armors") {
    return entry.armorBits ? entry.armorBits.toString(36) : null;
  }
  if (entry.collection === "feats") {
    return entry.featPrereqs ? encodeFeatMeta(entry.featPrereqs) : null;
  }
  if (entry.collection === "class-options") {
    const classes = entry.optionClasses?.join(",") ?? "";
    const level = entry.optionLevel === undefined ? "" : String(entry.optionLevel);
    return classes === "" && level === "" ? null : `${classes};${level}`;
  }
  return null;
}

function applyRowMeta(entry: IndexEntry, meta: string, tags: readonly string[]): void {
  if (entry.collection === "spells") {
    const [classField, spellField] = meta.split(";", 2);
    if (classField) {
      const levels = decodeClassLevels(classField, tags);
      if (levels.length > 0) entry.classLevels = levels;
    }
    const spellBits = spellField ? Number.parseInt(spellField, 36) : 0;
    if (spellBits > 0) entry.spellBits = spellBits;
    return;
  }
  if (entry.collection === "monsters") {
    const bits = Number.parseInt(meta, 36);
    if (bits > 0) entry.monsterBits = bits;
    return;
  }
  if (entry.collection === "items") {
    const bits = Number.parseInt(meta, 36);
    if (bits > 0) entry.itemBits = bits;
    return;
  }
  if (entry.collection === "weapons") {
    const bits = Number.parseInt(meta, 36);
    if (bits > 0) entry.weaponBits = bits;
    return;
  }
  if (entry.collection === "armors") {
    const bits = Number.parseInt(meta, 36);
    if (bits > 0) entry.armorBits = bits;
    return;
  }
  if (entry.collection === "feats") {
    const facts = decodeFeatMeta(meta);
    if (facts) entry.featPrereqs = facts;
    return;
  }
  if (entry.collection === "class-options") {
    const [classField = "", levelField = ""] = meta.split(";");
    const classes = classField.split(",").filter(Boolean);
    if (classes.length > 0) entry.optionClasses = classes;
    const level = Number.parseInt(levelField, 10);
    if (Number.isInteger(level) && level > 0) entry.optionLevel = level;
  }
}

/** `[value, runLength, …]`. Values repeat far more often than they vary here. */
export function rleEncode(values: readonly number[]): number[] {
  const out: number[] = [];
  for (const value of values) {
    const lastIndex = out.length - 1;
    if (out.length > 0 && out[lastIndex - 1] === value) {
      out[lastIndex] = (out[lastIndex] ?? 0) + 1;
    } else {
      out.push(value, 1);
    }
  }
  return out;
}

export function rleDecode(encoded: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    const value = encoded[i] ?? 0;
    const run = encoded[i + 1] ?? 0;
    for (let n = 0; n < run; n++) out.push(value);
  }
  return out;
}

export function encodeIndex(index: RefIndex): EncodedIndex {
  const anchorGaps: number[] = [];
  const anchors: string[] = [];
  let previous = -1;
  index.entries.forEach((e, row) => {
    if (e.anchor === undefined) return;
    anchorGaps.push(row - previous);
    anchors.push(e.anchor);
    previous = row;
  });
  const tagIndex = new Map(index.classTags.map((tag, i) => [tag, i]));
  const metas = index.entries.map((e) => encodeRowMeta(e, tagIndex));
  return {
    v: 2,
    meta: index.meta,
    buckets: index.buckets,
    ladders: index.ladders,
    rulesRoot: index.rulesRoot,
    rulesChapters: index.rulesChapters,
    classNames: index.classNames,
    classTags: index.classTags,
    ids: index.entries.map((e) => e.id),
    names: index.entries.map((e) => e.name),
    facets: index.entries.map((e) => e.facet),
    coll: rleEncode(index.entries.map((e) => collectionCode(e.collection))),
    levels: rleEncode(index.entries.map((e) => e.level)),
    anchorGaps,
    anchors,
    metaRuns: rleEncode(metas.map((m) => (m === null ? 0 : 1))),
    rowMeta: metas.filter((m): m is string => m !== null),
  };
}

export function decodeIndex(encoded: EncodedIndex): RefIndex {
  const coll = rleDecode(encoded.coll);
  const levels = rleDecode(encoded.levels);
  const anchorAt = new Map<number, string>();
  let row = -1;
  encoded.anchorGaps.forEach((gap, i) => {
    row += gap;
    anchorAt.set(row, encoded.anchors[i] ?? "");
  });
  const hasMeta = rleDecode(encoded.metaRuns);
  const metaFor = new Map<number, string>();
  let metaAt = 0;
  hasMeta.forEach((flag, i) => {
    if (flag === 1) metaFor.set(i, encoded.rowMeta[metaAt++] ?? "");
  });
  const entries: IndexEntry[] = [];
  for (let i = 0; i < encoded.ids.length; i++) {
    const collection = collectionAt(coll[i] ?? -1);
    // An unknown collection code means the index outran this build of the client;
    // dropping the row keeps the rest of the site usable.
    if (!collection) continue;
    const entry: IndexEntry = {
      id: encoded.ids[i] ?? "",
      name: encoded.names[i] ?? "",
      collection,
      facet: encoded.facets[i] ?? "",
      level: levels[i] ?? -1,
    };
    const anchor = anchorAt.get(i);
    if (anchor !== undefined) entry.anchor = anchor;
    const meta = metaFor.get(i);
    if (meta !== undefined) applyRowMeta(entry, meta, encoded.classTags);
    entries.push(entry);
  }
  return {
    meta: encoded.meta,
    entries,
    buckets: encoded.buckets,
    ladders: encoded.ladders,
    rulesRoot: encoded.rulesRoot,
    rulesChapters: encoded.rulesChapters,
    classNames: encoded.classNames,
    classTags: encoded.classTags,
  };
}
