/**
 * The one test that touches the real generator and the real vendored data: it
 * proves the index covers every in-scope entry, and that an id picked out of the
 * index actually lands in the shard the client would fetch for it.
 */
import type { Feat, RefDataMeta, RuleEntry } from "@pf1/schema";
import { beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FEAT_TYPES, featTypeCounts, searchIndex } from "../src/model/search.js";
import { CONDITION_IDS } from "../../../packages/engine/src/conditions.js";
import { bucketForId, shardPath } from "../src/shared/bucketing.js";
import { COLLECTIONS, type CollectionId } from "../src/shared/collections.js";
import type { DomainEntry } from "../src/shared/domains.js";
import { decodeIndex, type EncodedIndex, type RefIndex } from "../src/shared/indexCodec.js";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, "..");
const refDir = join(appRoot, "public/ref");
const dataDir = join(appRoot, "../../packages/data-pipeline/data");

/** Collections read out of `meta.json` — conditions come from the engine instead. */
const FROM_DATA = [
  "spells",
  "feats",
  "weapons",
  "armors",
  "items",
  "monsters",
  "monster-templates",
  "rules",
] as const;

let index: RefIndex;
let meta: RefDataMeta;

beforeAll(() => {
  // Unconditionally, in a fraction of a second: an index left from an earlier
  // data pin otherwise fails here as an unexplained version mismatch.
  execFileSync("bun", ["scripts/build-ref-index.ts"], { cwd: appRoot, stdio: "ignore" });
  index = decodeIndex(JSON.parse(readFileSync(join(refDir, "index.json"), "utf8")) as EncodedIndex);
  meta = JSON.parse(readFileSync(join(dataDir, "meta.json"), "utf8")) as RefDataMeta;
});

/** Section rows ("Use a Scroll" inside Use Magic Device) point into a page; they aren't entries. */
const pages = () => index.entries.filter((e) => e.anchor === undefined);

function readEntry<T>(collection: CollectionId, id: string): T | undefined {
  const path = shardPath(collection, bucketForId(id, index.buckets[collection] ?? 1));
  return (JSON.parse(readFileSync(join(refDir, path), "utf8")) as Record<string, T>)[id];
}

/** Cleric domains, subdomains, and druid domains share one collection. */
const domainCount = () =>
  (meta.counts.domains ?? 0) + (meta.counts.subdomains ?? 0) + (meta.counts.druidDomains ?? 0);

describe("generated index", () => {
  it("indexes every in-scope entry", () => {
    const expected =
      FROM_DATA.reduce((n, c) => n + (meta.counts[c] ?? 0), 0) +
      CONDITION_IDS.length +
      domainCount();
    expect(pages()).toHaveLength(expected);
  });

  it("matches the per-collection counts from meta.json", () => {
    for (const collection of FROM_DATA) {
      const got = pages().filter((e) => e.collection === collection).length;
      expect(got).toBe(meta.counts[collection] ?? 0);
    }
    expect(pages().filter((e) => e.collection === "conditions")).toHaveLength(CONDITION_IDS.length);
    expect(pages().filter((e) => e.collection === "domains")).toHaveLength(domainCount());
  });

  it("points every section row at a section its page really has", () => {
    const sections = index.entries.filter((e) => e.anchor !== undefined);
    expect(new Set(sections.map((e) => e.collection))).toEqual(new Set(["rules", "domains"]));
    for (const entry of sections) {
      const anchor = entry.anchor ?? "";
      if (entry.collection === "rules") {
        expect(readEntry<RuleEntry>("rules", entry.id)?.sections).toContainEqual({
          id: anchor,
          title: entry.name,
        });
        continue;
      }
      expect(entry.collection).toBe("domains");
      const domain = readEntry<DomainEntry>("domains", entry.id);
      expect(domain?.powers.find((p) => p.id === anchor)?.name).toBe(entry.name);
      expect(domain?.html).toContain(`data-section="${anchor}"`);
    }
  });

  it("stamps every domain power into its page, not only the indexed ones", () => {
    for (const { id } of pages().filter((e) => e.collection === "domains")) {
      const domain = readEntry<DomainEntry>("domains", id)!;
      expect(domain.powers.length).toBeGreaterThan(0);
      for (const power of domain.powers) {
        expect(domain.html).toContain(`data-section="${power.id}"`);
      }
    }
  });

  it("finds a domain power once, on the page that grants it", () => {
    const find = (query: string) =>
      searchIndex(index.entries, { query, collection: null, level: null, featType: null }, 50)
        .entries.filter((e) => e.anchor !== undefined && e.name === query)
        .map((e) => `${e.id}#${e.anchor}`);
    // Five subdomains keep Strength Surge; only the Strength domain lists it.
    expect(find("Strength Surge")).toEqual(["strength-domain#strength-surge"]);
    expect(find("Thundercloud")).toEqual(["cloud-subdomain#thundercloud"]);
    // Druid domain prose states its own powers; those paragraphs are the targets.
    expect(find("Cavesight")).toEqual(["cave-domain#cavesight"]);
  });

  it("links a subdomain to the domain it replaces", () => {
    expect(readEntry<DomainEntry>("domains", "cloud-subdomain")?.parents).toEqual([
      { id: "air-domain", name: "Air Domain" },
    ]);
  });

  it("names a rules contents page that exists", () => {
    expect(pages().some((e) => e.collection === "rules" && e.id === index.rulesRoot)).toBe(true);
  });

  it("lists rules chapters that each name a rules page", () => {
    const rulePages = new Set(
      pages()
        .filter((e) => e.collection === "rules")
        .map((e) => e.id),
    );
    expect(index.rulesChapters.length).toBeGreaterThan(0);
    for (const id of index.rulesChapters) expect(rulePages.has(id)).toBe(true);
  });

  it("addresses entries by name slug, never by Foundry id", () => {
    const idOf = (collection: string, name: string) =>
      pages().find((e) => e.collection === collection && e.name === name)?.id;
    expect(idOf("spells", "Mage Armor")).toBe("mage-armor");
    expect(idOf("feats", "Power Attack")).toBe("power-attack");
    expect(idOf("items", "Ring of Protection +2")).toBe("ring-of-protection-2");
    // A name-slug clash suffixes every entry in it with its source.
    expect(idOf("items", "Bag of Tricks (Gray)")).toBe("bag-of-tricks-gray-aquatic-adventures");
  });

  it("links feat prerequisites to the prerequisite's own URL id", () => {
    const numBuckets = index.buckets.feats ?? 1;
    const shard = JSON.parse(
      readFileSync(join(refDir, shardPath("feats", bucketForId("cleave", numBuckets))), "utf8"),
    ) as Record<string, Feat>;
    expect(shard.cleave?.prerequisites.feats.map((ref) => ref.id)).toContain("power-attack");
  });

  it("finds feats for every feat-type filter, so a renamed tag can't drop a chip", () => {
    const offered = featTypeCounts(index.entries).map((t) => t.featType);
    expect(offered).toEqual([...FEAT_TYPES]);
    const combat = searchIndex(
      index.entries,
      { query: "power attack", collection: "feats", level: null, featType: "Combat" },
      5,
    );
    expect(combat.entries[0]?.id).toBe("power-attack");
  });

  it("names every spellcasting class tag a spell lists", () => {
    expect(index.classNames.summonerUnchained).toBe("Summoner (Unchained)");
    expect(index.classNames.wizard).toBe("Wizard");
  });

  it("carries the pinned dataset versions", () => {
    expect(index.meta.dataVersion).toBe(meta.dataVersion);
    expect(index.meta.contentVersion).toBe(meta.contentVersion);
  });

  it("declares a bucket count for every collection", () => {
    for (const collection of COLLECTIONS) {
      expect(index.buckets[collection]).toBeGreaterThan(0);
    }
  });

  it("places every entry in the shard the client recomputes for it", () => {
    // One entry per (collection, bucket) pair is enough to cover every shard file
    // without re-reading 250 of them per assertion.
    const seen = new Set<string>();
    for (const entry of pages()) {
      const numBuckets = index.buckets[entry.collection] ?? 1;
      const path = shardPath(entry.collection, bucketForId(entry.id, numBuckets));
      if (seen.has(path)) continue;
      seen.add(path);
      const shard = JSON.parse(readFileSync(join(refDir, path), "utf8")) as Record<
        string,
        { name: string }
      >;
      expect(shard[entry.id]?.name).toBe(entry.name);
    }
    expect(seen.size).toBe(
      COLLECTIONS.reduce((n, collection) => n + (index.buckets[collection] ?? 0), 0),
    );
  });

  it("mirrors the condition ladders so the client needs no engine import", () => {
    expect(index.ladders.length).toBeGreaterThan(0);
    const ids = new Set(
      index.entries.filter((e) => e.collection === "conditions").map((e) => e.id),
    );
    for (const ladder of index.ladders) {
      for (const id of ladder) expect(ids.has(id)).toBe(true);
    }
  });
});
