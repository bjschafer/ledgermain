/**
 * Build the reference site's static payload from the committed vendored data in
 * `packages/data-pipeline/data/`: one columnar search index plus hash-bucketed
 * entry shards, written to `public/ref/` (gitignored — the source of truth stays
 * in the data package). Runs via predev/prebuild.
 *
 * A detail page fetches the index and the ~32-entry shard holding whatever the
 * player clicked. Feat relationships travel separately from the index. Nothing
 * records which shard an entry is in — the client recomputes `bucketForId` from
 * the id in the URL, which is why `src/shared/bucketing.ts` is imported here
 * rather than reimplemented.
 *
 * Collections whose vendored ids are opaque Foundry ids (spells, feats, gear)
 * are re-keyed here by name slug, so their URLs read `#/spells/mage-armor`.
 * The engine and saved characters keep the Foundry ids; only this payload
 * uses the slugs.
 *
 * Also copies the repo-root `OGL.txt` and `NOTICE.md` into `public/` so the
 * deployed site can serve the Open Game License and the mixed-license notice at
 * runtime (REQUIRED by OGL Sec. 10 whenever Open Game Content is distributed,
 * and by Paizo's Community Use Policy for attribution).
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CONDITIONS, CONDITION_LADDERS } from "../../../packages/engine/src/conditions.js";
import type {
  ArmorRef,
  Feat,
  FeatRef,
  Item,
  Monster,
  MonsterTemplate,
  RefDataMeta,
  RuleEntry,
  SourceRef,
  Spell,
  WeaponRef,
} from "@pf1/schema";

import { bucketCount, bucketForId } from "../src/shared/bucketing.js";
import {
  buildClassOptions,
  classOptionFacet,
  optionClasses,
  optionMinimumLevel,
  optionSectionFacet,
  sectionLevel,
  type ClassOptionEntry,
} from "../src/shared/classOptions.js";
import type { CollectionId } from "../src/shared/collections.js";
import { featPrereqFacts } from "../src/shared/featFacets.js";
import type { EncodedFeatGraph } from "../src/shared/featGraph.js";
import {
  armorFacet,
  conditionFacet,
  featFacet,
  itemFacet,
  monsterFacet,
  monsterTemplateFacet,
  ruleFacet,
  spellClassLevels,
  spellFacet,
  weaponFacet,
} from "../src/shared/facets.js";
import { slug } from "../src/shared/format.js";
import { armorSearchBits, itemSearchBits, weaponSearchBits } from "../src/shared/gearFacets.js";
import { encodeIndex, type IndexEntry, type RefIndex } from "../src/shared/indexCodec.js";
import { monsterSearchBits } from "../src/shared/monsterFacets.js";
import type { SpellEntry } from "../src/shared/spellEntry.js";
import { spellSearchBits } from "../src/shared/spellFacets.js";
import {
  summonSummaryOf,
  type SummonSummary,
  type SummonSummaryFile,
} from "../src/shared/summonSummary.js";
import { summonMonsterIds } from "../src/model/summonLists.js";
import { classOptionDrafts } from "./classOptionDrafts.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../../..");
const dataDir = join(repoRoot, "packages/data-pipeline/data");
// A test elsewhere in the workspace builds into its own directory, since the
// workspace runs package test suites in parallel against `public/`.
const publicDir = process.env.REF_INDEX_OUT_DIR ?? join(here, "../public");
const refDir = join(publicDir, "ref");

function readCollection<T>(file: string): Record<string, T> {
  return JSON.parse(readFileSync(join(dataDir, file), "utf8")) as Record<string, T>;
}

/**
 * Re-key a collection by name slug, mapping each Foundry id to its URL id.
 * Every entry in a name clash gets its first source's id appended, so no URL
 * depends on which of them sorts first.
 */
function readBySlug<T extends { id: string; name: string; sources?: SourceRef[] }>(
  file: string,
): { entries: Record<string, T>; urlIds: Map<string, string> } {
  const vendored = Object.values(readCollection<T>(file));
  const nameCount = new Map<string, number>();
  for (const e of vendored) nameCount.set(slug(e.name), (nameCount.get(slug(e.name)) ?? 0) + 1);
  const entries: Record<string, T> = {};
  const urlIds = new Map<string, string>();
  for (const e of vendored) {
    const base = slug(e.name);
    const source = e.sources?.[0]?.id;
    const id = nameCount.get(base)! > 1 && source ? `${base}-${slug(source)}` : base;
    if (!base || id in entries) {
      throw new Error(
        `[build-ref-index] no unique URL id in ${file} for "${e.name}" (got "${id}")`,
      );
    }
    entries[id] = { ...e, id };
    urlIds.set(e.id, id);
  }
  return { entries, urlIds };
}

const meta = JSON.parse(readFileSync(join(dataDir, "meta.json"), "utf8")) as RefDataMeta;

rmSync(refDir, { recursive: true, force: true });
mkdirSync(refDir, { recursive: true });

const indexEntries: IndexEntry[] = [];
const buckets: Record<string, number> = {};
let shardsWritten = 0;

/**
 * Index one collection and write its shards. Entries are walked in sorted-id
 * order purely so the output is byte-stable across runs.
 */
function emit<T extends { id: string; name: string }>(
  collection: CollectionId,
  entries: Record<string, T>,
  facet: (entry: T) => string,
  rowMeta?: (entry: T, row: IndexEntry) => void,
): void {
  const ids = Object.keys(entries).sort();
  const numBuckets = bucketCount(ids.length);
  buckets[collection] = numBuckets;

  const shards: Record<string, T>[] = Array.from({ length: numBuckets }, () => ({}));
  for (const id of ids) {
    const entry = entries[id];
    if (!entry) continue;
    const row: IndexEntry = {
      id,
      name: entry.name,
      collection,
      facet: facet(entry),
      level: -1,
    };
    rowMeta?.(entry, row);
    indexEntries.push(row);
    const shard = shards[bucketForId(id, numBuckets)];
    if (shard) shard[id] = entry;
  }

  const shardDir = join(refDir, "shards", collection);
  mkdirSync(shardDir, { recursive: true });
  shards.forEach((shard, bucket) => {
    writeFileSync(join(shardDir, `${bucket}.json`), JSON.stringify(shard));
    shardsWritten++;
  });
}

const vendoredSpells = readBySlug<Spell>("spells.json");
const spells: Record<string, SpellEntry> = {};
const namedSpell = (foundryId: string): Spell => {
  const urlId = vendoredSpells.urlIds.get(foundryId);
  const spell = urlId && vendoredSpells.entries[urlId];
  if (!spell) throw new Error(`[build-ref-index] a spell names unknown spell id ${foundryId}`);
  return spell;
};
for (const [id, { basedOn, seeAlso, ...spell }] of Object.entries(vendoredSpells.entries)) {
  const entry: SpellEntry = spell;
  if (basedOn) {
    entry.bases = basedOn
      .map(namedSpell)
      .map((base) => ({ id: base.id, name: base.name, description: base.description ?? "" }));
  }
  if (seeAlso) entry.related = seeAlso.map(namedSpell).map(({ id, name }) => ({ id, name }));
  spells[id] = entry;
}

// Only the tags some spell lists: the index ships this map to every visitor.
const spellClassTags = new Set(
  Object.values(spells).flatMap((s) => Object.keys(s.learnedAt.class)),
);
const classTags = [...spellClassTags].sort();
// Every class name, not just spellcasters: feat prerequisites name class
// levels too ("Dragon Disciple"), and a tag alone reads badly on a feat page.
const classNames: Record<string, string> = {};
for (const cls of Object.values(readCollection<{ tag: string; name: string }>("classes.json"))) {
  classNames[cls.tag] = cls.name;
}

const feats = readBySlug<Feat>("feats.json");
const featLink = (ref: FeatRef): FeatRef => {
  const id = feats.urlIds.get(ref.id);
  if (!id) throw new Error(`[build-ref-index] feat prerequisite "${ref.name}" names no feat`);
  return { ...ref, id };
};
for (const feat of Object.values(feats.entries)) {
  const p = feat.prerequisites;
  p.feats = p.feats.map(featLink);
  if (p.featsAnyOf) p.featsAnyOf = p.featsAnyOf.map((group) => group.map(featLink));
}

// Keep each any-one group intact for the tree; slugs are already rewritten.
const featGraph: EncodedFeatGraph = { v: 2, prerequisites: {} };
let featEdges = 0;
for (const id of Object.keys(feats.entries).sort()) {
  const { feats: required, featsAnyOf: anyOf } = feats.entries[id]!.prerequisites;
  if (!required.length && !anyOf?.length) continue;
  featGraph.prerequisites[id] = {};
  const requirements = featGraph.prerequisites[id];
  if (required.length) {
    requirements.required = required.map((ref) => ref.id);
    featEdges += required.length;
  }
  if (anyOf?.length) {
    requirements.anyOf = anyOf.map((group) => {
      featEdges += group.length;
      return group.map((ref) => ref.id);
    });
  }
}
const featGraphJson = JSON.stringify(featGraph);
writeFileSync(join(refDir, "feat-graph.json"), featGraphJson);

emit<SpellEntry>("spells", spells, spellFacet, (spell, row) => {
  row.level = spell.level;
  const classes = spellClassLevels(spell);
  if (classes.length > 0) row.classLevels = classes;
  const bits = spellSearchBits(spell);
  if (bits) row.spellBits = bits;
});
emit<Feat>("feats", feats.entries, featFacet, (feat, row) => {
  const facts = featPrereqFacts(feat);
  if (facts) row.featPrereqs = facts;
});
emit<WeaponRef>(
  "weapons",
  readBySlug<WeaponRef>("weapons.json").entries,
  weaponFacet,
  (weapon, row) => {
    row.weaponBits = weaponSearchBits(weapon);
  },
);
emit<ArmorRef>("armors", readBySlug<ArmorRef>("armors.json").entries, armorFacet, (armor, row) => {
  row.armorBits = armorSearchBits(armor);
});
emit<Item>("items", readBySlug<Item>("items.json").entries, itemFacet, (item, row) => {
  row.itemBits = itemSearchBits(item);
});
// Conditions have no vendored JSON: they are the engine's hand-authored
// clean-room table, emitted here as an ordinary collection.
emit("conditions", CONDITIONS, conditionFacet);
// The sidecar collections (emitted beside RefData, never RefData keys).
const monsters = readCollection<Monster>("monsters.json");
emit<Monster>("monsters", monsters, monsterFacet, (monster, row) => {
  const bits = monsterSearchBits(monster);
  if (bits) row.monsterBits = bits;
});

// One small file for the summon helper's rows: the list never fetches the
// bestiary, and a creature no summon list reaches costs the file nothing.
const summonSummaries: Record<string, SummonSummary> = {};
for (const id of summonMonsterIds()) {
  const monster = monsters[id];
  if (monster) summonSummaries[id] = summonSummaryOf(monster);
}
const summonJson = JSON.stringify({ v: 1, summaries: summonSummaries } satisfies SummonSummaryFile);
writeFileSync(join(refDir, "summon-summaries.json"), summonJson);
emit<MonsterTemplate>(
  "monster-templates",
  readCollection("monster-templates.json"),
  monsterTemplateFacet,
);

const rules = readCollection<RuleEntry>("rules.json");
emit<RuleEntry>("rules", rules, ruleFacet);

// The contents page is the one entry no other page lists as a child.
const childIds = new Set(Object.values(rules).flatMap((rule) => rule.children.map((c) => c.id)));
const rulesRoots = Object.keys(rules).filter((id) => !childIds.has(id));
if (rulesRoots.length !== 1) throw new Error(`expected one rules root, found ${rulesRoots.length}`);
const rulesRoot = rulesRoots[0]!;

/**
 * Section titles found on more pages than this ("Check", "Action", "Try
 * Again" on every skill) name a kind of paragraph, not a rule, and would bury
 * the specific ones in results. They stay linked from their own page.
 */
const GENERIC_SECTION_PAGES = 3;
const pagesWithTitle = new Map<string, number>();
for (const rule of Object.values(rules)) {
  for (const title of new Set(rule.sections.map((s) => s.title.toLowerCase()))) {
    pagesWithTitle.set(title, (pagesWithTitle.get(title) ?? 0) + 1);
  }
}
// Section rows share their page's id (and so its shard), after every page row.
for (const id of Object.keys(rules).sort()) {
  const rule = rules[id]!;
  for (const section of rule.sections) {
    const title = section.title.toLowerCase();
    if ((pagesWithTitle.get(title) ?? 0) > GENERIC_SECTION_PAGES) continue;
    if (title === rule.name.toLowerCase()) continue;
    indexEntries.push({
      id,
      name: section.title,
      collection: "rules",
      facet: `in ${rule.name}`,
      level: -1,
      anchor: section.id,
    });
  }
}

const classOptions = buildClassOptions(
  classOptionDrafts(readCollection),
  readCollection("class-features.json"),
);
emit<ClassOptionEntry>("class-options", classOptions, classOptionFacet, (option, row) => {
  row.optionClasses = [...optionClasses(option)];
  const level = optionMinimumLevel(option);
  if (level !== undefined) row.optionLevel = level;
});
// Each power is a section row on the page that grants it.
for (const id of Object.keys(classOptions).sort()) {
  const page = classOptions[id]!;
  const classes = [...optionClasses(page)];
  for (const section of page.sections) {
    if (section.inherited) continue;
    const level = sectionLevel(section);
    indexEntries.push({
      id,
      name: section.title,
      collection: "class-options",
      facet: optionSectionFacet(page, section),
      level: -1,
      anchor: section.id,
      optionClasses: classes,
      ...(level === undefined ? {} : { optionLevel: level }),
    });
  }
}

const index: RefIndex = {
  meta: {
    contentVersion: meta.contentVersion,
    dataVersion: meta.dataVersion,
    generatedAt: new Date().toISOString(),
  },
  entries: indexEntries,
  buckets,
  ladders: CONDITION_LADDERS.map((ladder) => [...ladder]),
  rulesRoot,
  rulesChapters: rules[rulesRoot]!.children.map((c) => c.id),
  classNames,
  classTags,
};

const indexJson = JSON.stringify(encodeIndex(index));
writeFileSync(join(refDir, "index.json"), indexJson);

// Ship the data and font licenses + NOTICE so the deployed site is compliant.
for (const file of ["OGL.txt", "OFL.txt", "NOTICE.md", "LICENSE"]) {
  copyFileSync(join(repoRoot, file), join(publicDir, file));
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
console.log(`[build-ref-index] ${indexEntries.length} entries, ${shardsWritten} shards`);
console.log(`[build-ref-index] index.json ${kb(Buffer.byteLength(indexJson))} -> ${refDir}`);
console.log(
  `[build-ref-index] summon-summaries.json ${kb(Buffer.byteLength(summonJson))} (${Object.keys(summonSummaries).length} creatures) -> ${refDir}`,
);
console.log(
  `[build-ref-index] feat-graph.json ${kb(Buffer.byteLength(featGraphJson))} (${featEdges} edges) -> ${refDir}`,
);
console.log(`[build-ref-index] also copied OGL.txt, OFL.txt, NOTICE.md, LICENSE -> ${publicDir}`);
