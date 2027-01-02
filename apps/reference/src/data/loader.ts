/**
 * The only module that fetches reference data. In-flight promises are cached
 * as well as results so a fast double-click never fetches a shard twice.
 */

import type { ConditionDef } from "@pf1/engine";
import type {
  ArmorRef,
  Feat,
  Item,
  Monster,
  MonsterTemplate,
  RuleEntry,
  WeaponRef,
} from "@pf1/schema";

import { bucketForId, shardPath } from "../shared/bucketing.js";
import type { ClassOptionEntry } from "../shared/classOptions.js";
import type { CollectionId } from "../shared/collections.js";
import { decodeFeatGraph, type EncodedFeatGraph, type FeatGraph } from "../shared/featGraph.js";
import { decodeIndex, type EncodedIndex, type RefIndex } from "../shared/indexCodec.js";
import type { SpellEntry } from "../shared/spellEntry.js";
import type { SummonSummary, SummonSummaryFile } from "../shared/summonSummary.js";

const BASE = `${import.meta.env.BASE_URL}ref`;

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

let indexCache: Promise<RefIndex> | undefined;

/** Load (and memoise) the search index. */
export function loadIndex(): Promise<RefIndex> {
  if (!indexCache) {
    indexCache = getJson<EncodedIndex>("index.json").then(decodeIndex);
  }
  return indexCache;
}

let featGraphCache: Promise<FeatGraph> | undefined;

/** Load the feat relationships once, and only for readers who open a feat page. */
export function loadFeatGraph(): Promise<FeatGraph> {
  if (!featGraphCache) {
    featGraphCache = getJson<EncodedFeatGraph>("feat-graph.json").then(decodeFeatGraph);
  }
  return featGraphCache;
}

let summonSummariesCache: Promise<Record<string, SummonSummary>> | undefined;

/** Load the summon helper's row facts once; the level page fetches no bestiary. */
export function loadSummonSummaries(): Promise<Record<string, SummonSummary>> {
  if (!summonSummariesCache) {
    summonSummariesCache = getJson<SummonSummaryFile>("summon-summaries.json").then(
      (file) => file.summaries,
    );
  }
  return summonSummariesCache;
}

/** The full entry shape for each collection, keyed by collection id. */
export interface EntryByCollection {
  spells: SpellEntry;
  feats: Feat;
  weapons: WeaponRef;
  armors: ArmorRef;
  items: Item;
  conditions: ConditionDef;
  monsters: Monster;
  "monster-templates": MonsterTemplate;
  rules: RuleEntry;
  "class-options": ClassOptionEntry;
}

export type AnyEntry = EntryByCollection[CollectionId];

const shardCache = new Map<string, Promise<Record<string, AnyEntry>>>();

/**
 * Fetch the one shard that can hold `id` and return the entry, or `null` when
 * the id isn't there (a stale bookmark, or a hand-edited URL).
 */
export async function loadEntry<C extends CollectionId>(
  index: RefIndex,
  collection: C,
  id: string,
): Promise<EntryByCollection[C] | null> {
  const numBuckets = index.buckets[collection] ?? 1;
  const path = shardPath(collection, bucketForId(id, numBuckets));
  let shard = shardCache.get(path);
  if (!shard) {
    shard = getJson<Record<string, AnyEntry>>(path);
    shardCache.set(path, shard);
  }
  const entries = await shard;
  return (entries[id] as EntryByCollection[C] | undefined) ?? null;
}
