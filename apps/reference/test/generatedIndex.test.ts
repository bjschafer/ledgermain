/**
 * The one test that touches the real generator and the real vendored data: it
 * proves the index covers every in-scope entry, and that an id picked out of the
 * index actually lands in the shard the client would fetch for it.
 */
import type {
  ArmorRef,
  Feat,
  Item,
  Monster,
  RefDataMeta,
  RuleEntry,
  Spell,
  WeaponRef,
} from "@pf1/schema";
import { beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  EMPTY_FACETS,
  optionClassChoices,
  optionLevelChoices,
  type ClassOptionFacets,
  type FeatFacets,
  type SpellFacets,
} from "../src/model/searchFacets.js";
import {
  EMPTY_FILTER,
  FEAT_TYPES,
  featTypeCounts,
  optionKindCounts,
  searchIndex,
} from "../src/model/search.js";
import { SEARCH_ALIASES } from "../src/model/searchAliases.js";
import { formatCastingTime, formatSpellSave } from "../src/model/spellStats.js";
import { summonMonsterIds } from "../src/model/summonLists.js";
import { CONDITION_IDS } from "../../../packages/engine/src/conditions.js";
import { CATALOGS } from "../scripts/classOptionDrafts.js";
import { bucketForId, shardPath } from "../src/shared/bucketing.js";
import {
  optionClasses,
  optionMinimumLevel,
  sectionLevel,
  type ClassOptionEntry,
} from "../src/shared/classOptions.js";
import { COLLECTIONS, type CollectionId } from "../src/shared/collections.js";
import { featPrereqFacts } from "../src/shared/featFacets.js";
import { decodeFeatGraph, type EncodedFeatGraph } from "../src/shared/featGraph.js";
import type { SpellEntry } from "../src/shared/spellEntry.js";
import {
  decodeIndex,
  type EncodedIndex,
  type IndexEntry,
  type RefIndex,
} from "../src/shared/indexCodec.js";
import {
  armorProficiency,
  armorSlot,
  gearPriceCp,
  isMagicItem,
  itemMagic,
  itemSearchBits,
  itemSlot,
  weaponCategory,
  weaponProficiency,
  type ArmorFacets,
  type ItemFacets,
  type WeaponFacets,
} from "../src/shared/gearFacets.js";
import {
  monsterCreatureType,
  monsterCrUnits,
  monsterEnvironmentTerms,
  monsterSize,
  parseCr,
  type MonsterFacets,
} from "../src/shared/monsterFacets.js";
import { RELATED_RULES } from "../src/shared/relatedRules.js";
import type { SummonSummaryFile } from "../src/shared/summonSummary.js";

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
let summonPayload: SummonSummaryFile;

beforeAll(() => {
  // Unconditionally, in a fraction of a second: an index left from an earlier
  // data pin otherwise fails here as an unexplained version mismatch.
  execFileSync("bun", ["scripts/build-ref-index.ts"], { cwd: appRoot, stdio: "ignore" });
  index = decodeIndex(JSON.parse(readFileSync(join(refDir, "index.json"), "utf8")) as EncodedIndex);
  meta = JSON.parse(readFileSync(join(dataDir, "meta.json"), "utf8")) as RefDataMeta;
  summonPayload = JSON.parse(
    readFileSync(join(refDir, "summon-summaries.json"), "utf8"),
  ) as SummonSummaryFile;
});

/** Section rows ("Use a Scroll" inside Use Magic Device) point into a page; they aren't entries. */
const pages = () => index.entries.filter((e) => e.anchor === undefined);

function readEntry<T>(collection: CollectionId, id: string): T | undefined {
  const path = shardPath(collection, bucketForId(id, index.buckets[collection] ?? 1));
  return (JSON.parse(readFileSync(join(refDir, path), "utf8")) as Record<string, T>)[id];
}

/** Every class-option catalog's entries land in the one collection. */
const optionCount = () =>
  CATALOGS.reduce(
    (n, [, file]) => n + Object.keys(JSON.parse(readFileSync(join(dataDir, file), "utf8"))).length,
    0,
  );

describe("generated index", () => {
  it("indexes every in-scope entry", () => {
    const expected =
      FROM_DATA.reduce((n, c) => n + (meta.counts[c] ?? 0), 0) +
      CONDITION_IDS.length +
      optionCount();
    expect(pages()).toHaveLength(expected);
  });

  it("matches the per-collection counts from meta.json", () => {
    for (const collection of FROM_DATA) {
      const got = pages().filter((e) => e.collection === collection).length;
      expect(got).toBe(meta.counts[collection] ?? 0);
    }
    expect(pages().filter((e) => e.collection === "conditions")).toHaveLength(CONDITION_IDS.length);
    expect(pages().filter((e) => e.collection === "class-options")).toHaveLength(optionCount());
  });

  it("points every section row at a section its page really has", () => {
    const sections = index.entries.filter((e) => e.anchor !== undefined);
    expect(new Set(sections.map((e) => e.collection))).toEqual(new Set(["rules", "class-options"]));
    for (const entry of sections) {
      const anchor = entry.anchor ?? "";
      if (entry.collection === "rules") {
        const rule = readEntry<RuleEntry>("rules", entry.id);
        expect(rule?.sections).toContainEqual({ id: anchor, title: entry.name });
        expect(rule?.html).toContain(`data-section="${anchor}"`);
        continue;
      }
      const option = readEntry<ClassOptionEntry>("class-options", entry.id);
      expect(option?.sections.find((s) => s.id === anchor)?.title).toBe(entry.name);
      expect(option?.html).toContain(`data-section="${anchor}"`);
    }
  });

  it("lists exactly the sections each rules page stamps into its html", () => {
    for (const entry of pages().filter((e) => e.collection === "rules")) {
      const rule = readEntry<RuleEntry>("rules", entry.id)!;
      const markers = [...rule.html.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]!);
      expect(markers).toEqual(rule.sections.map((s) => s.id));
    }
  });

  it("drops the image-only Grapple Flow Chart section and keeps the actionable one", () => {
    const grapple = readEntry<RuleEntry>("rules", "grapple");
    expect(grapple).toBeDefined();
    expect(grapple!.sections.map((s) => s.id)).not.toContain("grapple-flow-chart");
    expect(grapple!.html).not.toContain("grapple-flow-chart");
    expect(grapple!.sections).toContainEqual({
      id: "if-you-are-grappled",
      title: "If You Are Grappled",
    });
    // The old search row and its deep link are gone with the heading; the page itself remains.
    expect(index.entries.some((e) => e.id === "grapple" && e.anchor === "grapple-flow-chart")).toBe(
      false,
    );
    expect(pages().some((e) => e.collection === "rules" && e.id === "grapple")).toBe(true);
  });

  it("stamps every listed power into its page, indexed or not", () => {
    for (const { id } of pages().filter((e) => e.collection === "class-options")) {
      const option = readEntry<ClassOptionEntry>("class-options", id)!;
      for (const s of option.sections) expect(option.html).toContain(`data-section="${s.id}"`);
    }
  });

  it("finds a power once, on the page that grants it", () => {
    const find = (query: string) =>
      searchIndex(index.entries, { ...EMPTY_FILTER, query }, 50)
        .entries.filter((e) => e.anchor !== undefined && e.name.startsWith(query))
        .map((e) => `${e.id}#${e.anchor}`);
    // Five subdomains keep Strength Surge; only the Strength domain lists it.
    expect(find("Strength Surge")).toEqual(["strength-domain#strength-surge"]);
    expect(find("Thundercloud")).toEqual(["cloud-subdomain#thundercloud"]);
    // Druid domain prose states its own powers; those paragraphs are the targets.
    expect(find("Cavesight")).toEqual(["cave-domain#cavesight"]);
    // Run-in powers: a bloodline's, and an oracle revelation.
    expect(find("Acidic Ray")).toEqual(["aberrant-sorcerer-bloodline#acidic-ray-sp"]);
    expect(find("Sacred Council")).toEqual(["ancestor-oracle-mystery#sacred-council-su"]);
  });

  it("resolves every search alias to a real entry", () => {
    const keys = new Set(index.entries.map((e) => `${e.collection}/${e.id}/${e.anchor ?? ""}`));
    for (const alias of SEARCH_ALIASES) {
      for (const target of alias.targets) {
        expect(keys.has(`${target.collection}/${target.id}/${target.anchor ?? ""}`)).toBe(true);
      }
    }
  });

  describe("related rules", () => {
    const page = (collection: CollectionId, id: string) =>
      pages().find((e) => e.collection === collection && e.id === id);
    const sectionRow = (collection: CollectionId, id: string, anchor: string) =>
      index.entries.find((e) => e.collection === collection && e.id === id && e.anchor === anchor);

    it("covers the table questions it curates", () => {
      expect(Object.keys(RELATED_RULES)).toEqual(
        expect.arrayContaining([
          "conditions:grappled",
          "conditions:prone",
          "conditions:unconscious",
          "spells:invisibility",
          "spells:haste",
          "feats:power-attack",
        ]),
      );
    });

    it("resolves every curated link to a generated page and section", () => {
      for (const [source, links] of Object.entries(RELATED_RULES)) {
        const [collection, id] = source.split(":") as [CollectionId, string];
        expect(page(collection, id), source).toBeDefined();
        expect(links.length, source).toBeGreaterThan(0);
        const labels = new Set<string>();
        for (const link of links) {
          expect(link.label.trim().length, `${source} label`).toBeGreaterThan(0);
          expect(labels.has(link.label), `${source} repeats "${link.label}"`).toBe(false);
          labels.add(link.label);
          expect(`${link.collection}:${link.id}`, `${source} links to itself`).not.toBe(source);
          expect(page(link.collection, link.id), `${source} -> ${link.label}`).toBeDefined();
          if (link.section) {
            expect(
              sectionRow(link.collection, link.id, link.section),
              `${source} -> ${link.collection}/${link.id}#${link.section}`,
            ).toBeDefined();
          }
        }
      }
    });

    it("points every section at a non-empty passage", () => {
      for (const links of Object.values(RELATED_RULES)) {
        for (const link of links) {
          if (!link.section) continue;
          expect(link.collection, `${link.id}#${link.section}`).toBe("rules");
          const rule = readEntry<RuleEntry>("rules", link.id)!;
          const at = rule.html.indexOf(`data-section="${link.section}"`);
          expect(at, `${link.id}#${link.section}`).toBeGreaterThanOrEqual(0);
          const next = rule.html.indexOf('data-section="', at + 1);
          const text = rule.html
            .slice(at, next === -1 ? undefined : next)
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          const row = sectionRow("rules", link.id, link.section)!;
          expect(
            text.replace(row.name, "").trim().length,
            `${link.id}#${link.section}`,
          ).toBeGreaterThan(0);
        }
      }
    });

    it("leaves feat prerequisites and dependents to the feat page's own sections", () => {
      expect(RELATED_RULES["feats:power-attack"]!.some((link) => link.collection === "feats")).toBe(
        false,
      );
    });
  });

  it("finds the spoken names and shorthands in the real index", () => {
    const top = (query: string) =>
      searchIndex(index.entries, { ...EMPTY_FILTER, query }, 10).entries;
    expect(top("lesser restoration")[0]?.id).toBe("restoration-lesser");
    expect(top("mass cure light wounds")[0]?.id).toBe("cure-light-wounds-mass");
    expect(top("greater invisibility").map((e) => e.id)).toContain("invisibility-greater");
    expect(top("strength bull")[0]?.id).toBe("bull-s-strength");
    expect(top("fire ball")[0]?.id).toBe("fireball");
    expect(top("5 ft step")[0]?.id).toBe("take-5-foot-step");
    expect(top("summon monster 3")[0]?.id).toBe("summon-monster-iii");
    expect(top("CLW")[0]?.id).toBe("cure-light-wounds");
    expect(top("magic missle")[0]?.id).toBe("magic-missile");
  });

  it("puts shorthand targets ahead of unrelated substrings", () => {
    const names = (query: string) =>
      searchIndex(index.entries, { ...EMPTY_FILTER, query }, 50).entries.map(
        (e) => `${e.collection}/${e.id}${e.anchor ? `#${e.anchor}` : ""}`,
      );
    expect(names("DR")[0]).toBe("rules/damage-reduction");
    expect(names("DR")).toContain("rules/common-terms#damage-reduction-dr");
    expect(names("DR").indexOf("rules/drag")).toBeGreaterThan(0);
    expect(names("SR")[0]).toBe("rules/special-abilities-spell-resistance");
    expect(names("CMD")[0]).toBe("rules/special-attacks-combat-maneuvers#combat-maneuver-defense");
    expect(names("AoO")[0]).toBe("rules/attacks-of-opportunity");
    expect(names("TWF").slice(0, 2)).toEqual([
      "rules/two-weapon-fighting",
      "feats/two-weapon-fighting",
    ]);
    const sneak = names("sneak");
    expect(sneak).toContain("rules/stealth");
    expect(sneak).toContain("class-options/order-of-the-blossom#sneak-attack-ex");
    expect(sneak.indexOf("class-options/order-of-the-blossom#sneak-attack-ex")).toBeLessThan(
      sneak.indexOf("rules/stealth"),
    );
  });

  it("returns nothing for nonsense and keeps a Spells-only query", () => {
    expect(searchIndex(index.entries, { ...EMPTY_FILTER, query: "asdfqwerzxcv" }, 50).total).toBe(
      0,
    );
    const spells = searchIndex(
      index.entries,
      { ...EMPTY_FILTER, query: "lesser restoration", collection: "spells" },
      50,
    );
    expect(spells.entries[0]?.id).toBe("restoration-lesser");
    expect(spells.total).toBe(1);
  });

  it("puts exact Fireball ahead of Delayed Blast Fireball", () => {
    const ids = searchIndex(index.entries, { ...EMPTY_FILTER, query: "fireball" }, 50).entries.map(
      (e) => e.id,
    );
    expect(ids[0]).toBe("fireball");
    expect(ids.indexOf("fireball")).toBeLessThan(ids.indexOf("delayed-blast-fireball"));
  });

  it("keeps a name shared across kinds on distinct URLs", () => {
    const ids = pages()
      .filter((e) => e.collection === "class-options" && e.name === "Aberrant")
      .map((e) => e.id)
      .sort();
    expect(ids).toEqual([
      "aberrant-bloodrager-bloodline",
      "aberrant-eidolon-subtype",
      "aberrant-sorcerer-bloodline",
    ]);
  });

  it("links a variant to the option it modifies", () => {
    expect(readEntry<ClassOptionEntry>("class-options", "cloud-subdomain")?.parents).toEqual([
      { id: "air-domain", name: "Air Domain" },
    ]);
    expect(readEntry<ClassOptionEntry>("class-options", "warped")?.parents).toEqual([
      { id: "aberrant-sorcerer-bloodline", name: "Aberrant" },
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

  it("quotes the spells another spell is written against, nearest first", () => {
    const restoration = readEntry<SpellEntry>("spells", "restoration");
    expect(restoration?.bases?.map((b) => b.id)).toEqual(["restoration-lesser"]);
    expect(restoration?.bases?.[0]?.description).toContain(
      "1d4 points of temporary ability damage",
    );
    expect(readEntry<SpellEntry>("spells", "beast-shape-iii")?.bases?.map((b) => b.id)).toEqual([
      "beast-shape-ii",
      "beast-shape-i",
    ]);
  });

  it("links the spells one use of another functions as by URL id", () => {
    expect(readEntry<SpellEntry>("spells", "polymorph")?.related).toEqual([
      { id: "beast-shape-ii", name: "Beast Shape II" },
      { id: "elemental-body-i", name: "Elemental Body I" },
      { id: "alter-self", name: "Alter Self" },
    ]);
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
      {
        ...EMPTY_FILTER,
        query: "power attack",
        collection: "feats",
        facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, type: "Combat" } },
      },
      5,
    );
    expect(combat.entries[0]?.id).toBe("power-attack");
  });

  it("names every spellcasting class tag a spell lists", () => {
    expect(index.classNames.summonerUnchained).toBe("Summoner (Unchained)");
    expect(index.classNames.wizard).toBe("Wizard");
  });

  it("names non-spellcasting classes too, for feat class-level prerequisites", () => {
    // Dragon Disciple has no spell list, so it is not a classTags entry; feat
    // prerequisites still need its display name.
    expect(index.classNames.dragonDisciple).toBe("Dragon Disciple");
    expect(index.classTags).not.toContain("dragonDisciple");
  });

  describe("spell search facets", () => {
    const spells = (spells: Partial<SpellFacets>, query = "haste") =>
      searchIndex(
        index.entries,
        {
          ...EMPTY_FILTER,
          query,
          collection: "spells",
          facets: { ...EMPTY_FACETS, spells: { ...EMPTY_FACETS.spells, ...spells } },
        },
        500,
      ).entries.map((e) => e.id);

    it("files Haste at summoner 2 and wizard 3, not wizard 2", () => {
      expect(spells({ class: "summoner", level: 2 })).toContain("haste");
      expect(spells({ class: "wizard", level: 3 })).toContain("haste");
      expect(spells({ class: "wizard", level: 2 })).not.toContain("haste");
      expect(spells({ level: 2 })).toContain("haste");
      expect(spells({ level: 3 })).toContain("haste");
    });

    it("tells the unchained summoner's list from the original's", () => {
      const haste = index.entries.find((e) => e.collection === "spells" && e.id === "haste");
      const levels = Object.fromEntries(haste?.classLevels ?? []);
      expect(levels.summoner).toBe(2);
      expect(levels.summonerUnchained).toBe(3);
      expect(index.classNames.summonerUnchained).toBe("Summoner (Unchained)");
    });

    it("reaches a class past the four a result row used to print", () => {
      const haste = index.entries.find((e) => e.id === "haste" && e.collection === "spells");
      expect((haste?.classLevels ?? []).length).toBeGreaterThan(4);
      expect(spells({ class: "medium", level: 2 })).toContain("haste");
    });

    it("finds a cantrip on its class's level 0 and none on a class without cantrips", () => {
      expect(spells({ class: "wizard", level: 0 }, "light")).toContain("light");
      expect(spells({ class: "paladin", level: 0 }, "")).toEqual([]);
    });

    it("combines name, class, level, school, casting time and qualified saves", () => {
      const hold = {
        class: "wizard",
        level: 3,
        school: "enc",
        time: "standard",
        save: "will",
      } as const;
      expect(spells(hold, "hold person")).toEqual(["hold-person"]);
      expect(spells({ ...hold, level: 2 }, "hold person")).not.toContain("hold-person");
      expect(spells({ ...hold, school: "evo" }, "hold person")).not.toContain("hold-person");
      expect(spells({ ...hold, time: "round" }, "hold person")).not.toContain("hold-person");
      expect(spells({ ...hold, save: "ref" }, "hold person")).not.toContain("hold-person");
      expect(spells(hold, "fireball")).not.toContain("hold-person");
      expect(formatSpellSave(readEntry<Spell>("spells", "hold-person")!)).toBe(
        "Will negates; see text",
      );
    });

    it("distinguishes a one-round summon, a full-round action, and hour-long casting", () => {
      expect(
        spells({ class: "wizard", level: 1, school: "con", time: "round" }, "summon monster i"),
      ).toContain("summon-monster-i");
      expect(spells({ time: "full" }, "summon monster i")).not.toContain("summon-monster-i");
      expect(formatCastingTime(readEntry<Spell>("spells", "summon-monster-i")!)).toBe("1 round");
      expect(spells({ time: "hour", save: "will" }, "scrying")).toContain("scrying");
    });

    it("keeps alternate casting times and saves without duplicating results", () => {
      for (const time of ["standard", "full"] as const) {
        const found = spells({ time, save: "ref" }, "shackle").filter((id) => id === "shackle");
        expect(found).toEqual(["shackle"]);
      }
      expect(formatCastingTime(readEntry<Spell>("spells", "shackle")!)).toBe(
        "Standard action or 1 full round",
      );
      const cure = spells({ time: "standard", save: "will" }, "cure light wounds");
      expect(cure.filter((id) => id === "cure-light-wounds")).toEqual(["cure-light-wounds"]);
      const pyrotechnics = readEntry<Spell>("spells", "pyrotechnics")!;
      expect(spells({ save: "will" }, "pyrotechnics")).toContain("pyrotechnics");
      expect(spells({ save: "fort" }, "pyrotechnics")).toContain("pyrotechnics");
      expect(formatSpellSave(pyrotechnics)).toBe(
        "Fireworks: Will negates · Smoke Cloud: Fortitude negates; see text",
      );
    });

    it("does not mistake a follow-up move or free action for a casting time", () => {
      expect(spells({ time: "move" }, "ball lightning")).not.toContain("ball-lightning");
      expect(spells({ time: "standard", save: "ref" }, "ball lightning")).toContain(
        "ball-lightning",
      );
      expect(spells({ time: "free" }, "flame steed")).not.toContain("flame-steed");
      expect(spells({ time: "minute", save: "fort" }, "flame steed")).toContain("flame-steed");
      expect(formatCastingTime(readEntry<Spell>("spells", "flame-steed")!)).toBe("10 minutes");
    });

    it("finds literal None, not missing saves or prose that mentions a conditional none", () => {
      expect(spells({ save: "none" }, "grand destiny")).toContain("grand-destiny");
      expect(spells({ save: "none" }, "magic missile")).not.toContain("magic-missile");
      expect(spells({ save: "none" }, "fire seeds")).not.toContain("fire-seeds");
      expect(spells({ save: "ref" }, "fire seeds")).toContain("fire-seeds");
      expect(formatSpellSave(readEntry<Spell>("spells", "fire-seeds")!)).toBe(
        "none or Reflex half; see text",
      );
      expect(spells({ save: "will" }, "redcap's touch")).toContain("redcap-s-touch");
      expect(formatSpellSave(readEntry<Spell>("spells", "redcap-s-touch")!)).toBe(
        "Will negates (object)",
      );
      expect(spells({ save: "special" }, "mirror transport")).toContain("mirror-transport");
    });
    it("carries class data for every spell some class lists, and for no other", () => {
      const raw = JSON.parse(readFileSync(join(dataDir, "spells.json"), "utf8")) as Record<
        string,
        Spell
      >;
      const listed = Object.values(raw).filter((s) => Object.keys(s.learnedAt.class).length > 0);
      const withClasses = pages().filter(
        (e) => e.collection === "spells" && (e.classLevels?.length ?? 0) > 0,
      );
      expect(withClasses).toHaveLength(listed.length);
      expect(index.classTags).toContain("summonerUnchained");
      for (const entry of withClasses) {
        for (const [tag] of entry.classLevels ?? []) expect(index.classTags).toContain(tag);
      }
    });
  });

  describe("monster search facets", () => {
    const monsters = (patch: Partial<MonsterFacets>, query = "") =>
      searchIndex(
        index.entries,
        {
          ...EMPTY_FILTER,
          query,
          collection: "monsters",
          facets: { ...EMPTY_FACETS, monsters: { ...EMPTY_FACETS.monsters, ...patch } },
        },
        4000,
      ).entries;

    it("finds a CR 5 undead", () => {
      const found = monsters({ crMin: "5", crMax: "5", type: "undead" });
      expect(found.length).toBeGreaterThan(5);
      expect(found.map((e) => e.id)).toContain("mummy");
      for (const entry of found) {
        expect(monsterCrUnits(entry.monsterBits ?? 0)).toBe(120);
        expect(monsterCreatureType(entry.monsterBits ?? 0)).toBe("undead");
      }
    });

    it("keeps a third below a half", () => {
      const third = monsters({ crMin: "1/3", crMax: "1/3" }).map((e) => e.id);
      const half = monsters({ crMin: "1/2", crMax: "1/2" }).map((e) => e.id);
      expect(third).toContain("dog");
      expect(third).not.toContain("badger");
      expect(half).toContain("badger");
      expect(half).not.toContain("dog");
    });

    it("compares two and ten numerically", () => {
      const two = monsters({ crMin: "2", crMax: "2" }).map((e) => e.id);
      const ten = monsters({ crMin: "10", crMax: "10" }).map((e) => e.id);
      expect(two).toContain("ant_giant_ant");
      expect(two).not.toContain("adlet");
      expect(ten).toContain("adlet");
      expect(ten).not.toContain("ant_giant_ant");
    });

    it("leaves either CR bound open", () => {
      for (const entry of monsters({ crMin: "20" })) {
        expect(monsterCrUnits(entry.monsterBits ?? 0) ?? 0).toBeGreaterThanOrEqual(20 * 24);
      }
      const weak = monsters({ crMax: "1/2" });
      expect(weak.map((e) => e.id)).toContain("badger");
      for (const entry of weak) {
        expect(monsterCrUnits(entry.monsterBits ?? 0) ?? 0).toBeLessThanOrEqual(12);
      }
    });

    it("reads the printed CR, never the mythic rank", () => {
      const ten = monsters({ crMin: "10", crMax: "10" }).map((e) => e.id);
      expect(ten).not.toContain("baba_yaga");
      expect(monsters({ crMin: "30", crMax: "30" }).map((e) => e.id)).toContain("baba_yaga");
      const baba = index.entries.find((e) => e.id === "baba_yaga");
      expect(baba?.facet).toContain("CR 30/MR 10");
    });

    it("matches a compound environment on every terrain it names", () => {
      const brownie = monsters({ environment: "forest" }).map((e) => e.id);
      expect(brownie).toContain("brownie");
      expect(monsters({ environment: "plains" }).map((e) => e.id)).toContain("brownie");
      for (const entry of monsters({ environment: "forest" })) {
        expect(monsterEnvironmentTerms(entry.monsterBits ?? 0)).toContain("forest");
      }
    });

    it("keeps any distinct from a missing environment", () => {
      const anywhere = monsters({ environment: "any" }).map((e) => e.id);
      expect(anywhere).toContain("allip");
      expect(anywhere).not.toContain("air_elemental--elder_air_elemental");
      const forest = monsters({ environment: "forest" }).map((e) => e.id);
      expect(forest).not.toContain("allip");
      expect(forest).not.toContain("air_elemental--elder_air_elemental");
    });

    it("does not match an unknown type, size or CR to a specific filter", () => {
      const captain = "draugr--draugr_captain";
      expect(monsters({ type: "undead" }).map((e) => e.id)).not.toContain(captain);
      expect(monsters({ size: "Medium" }).map((e) => e.id)).not.toContain(captain);
      expect(monsters({ crMin: "3", crMax: "3" }).map((e) => e.id)).toContain(captain);
    });

    it("sorts every monster by CR, with an unrecorded CR last", () => {
      const units = monsters({}).map((e) => monsterCrUnits(e.monsterBits ?? 0));
      const known = units.filter((unit): unit is number => unit !== null);
      expect(known).toEqual([...known].sort((a, b) => a - b));
      expect(units.slice(known.length).every((unit) => unit === null)).toBe(true);
    });

    it("carries the facts each statblock prints", () => {
      const raw = JSON.parse(readFileSync(join(dataDir, "monsters.json"), "utf8")) as Record<
        string,
        Monster
      >;
      const rows = pages().filter((e) => e.collection === "monsters");
      expect(rows.filter((e) => e.monsterBits === undefined).map((e) => e.id)).toEqual([
        "brambleblight--animated_bramble",
      ]);
      for (const entry of rows) {
        const statblock = raw[entry.id]!;
        const bits = entry.monsterBits ?? 0;
        expect(monsterCreatureType(bits) as string | null).toBe(statblock.creatureType ?? null);
        expect(monsterSize(bits) as string | null).toBe(statblock.size ?? null);
        const cr = statblock.cr === "" ? null : parseCr(statblock.cr);
        expect(monsterCrUnits(bits)).toBe(cr === null ? null : Math.round(cr * 24));
      }
    });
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

describe("feat graph", () => {
  const graph = () =>
    decodeFeatGraph(
      JSON.parse(readFileSync(join(refDir, "feat-graph.json"), "utf8")) as EncodedFeatGraph,
    );

  let feats: Map<string, Feat> | undefined;
  /** Every feat shard, keyed by URL id — the graph's ids and names' source. */
  const allFeats = () => {
    if (feats) return feats;
    feats = new Map();
    for (let bucket = 0; bucket < (index.buckets.feats ?? 1); bucket++) {
      const shard = JSON.parse(
        readFileSync(join(refDir, shardPath("feats", bucket)), "utf8"),
      ) as Record<string, Feat>;
      for (const [id, feat] of Object.entries(shard)) feats.set(id, feat);
    }
    return feats;
  };

  it("keeps every feat requirement in its own group and links only to other feat pages", () => {
    const g = graph();
    const entries = allFeats();
    const linked = new Map<string, EncodedFeatGraph["prerequisites"][string]>();
    for (const [id, feat] of entries) {
      const required = feat.prerequisites.feats.map((ref) => ref.id);
      const anyOf = feat.prerequisites.featsAnyOf?.map((group) => group.map((ref) => ref.id)) ?? [];
      if (required.length || anyOf.length) {
        linked.set(id, {
          ...(required.length ? { required } : {}),
          ...(anyOf.length ? { anyOf } : {}),
        });
        for (const ref of [...required, ...anyOf.flat()]) {
          expect(entries.has(ref)).toBe(true);
          expect(ref).not.toBe(id);
        }
      }
    }
    expect(g.prerequisites).toEqual(linked);
  });

  it("keeps the two alternatives for Improvised Weapon Mastery together", () => {
    const g = graph();
    const mastery = g.prerequisites.get("improvised-weapon-mastery");
    const alternatives = mastery?.anyOf?.find((group) => group.includes("catch-off-guard"));
    expect(new Set(alternatives)).toEqual(new Set(["catch-off-guard", "throw-anything"]));
    expect(mastery?.required ?? []).not.toContain("catch-off-guard");
    expect(g.dependents.get("catch-off-guard")).toContainEqual({
      id: "improvised-weapon-mastery",
      kind: "anyOf",
    });
  });

  it("finds the shared Great Cleave branch from either of its prerequisites", () => {
    const g = graph();
    const greatCleave = { id: "great-cleave", kind: "required" } as const;
    expect(g.dependents.get("power-attack")).toContainEqual({ id: "cleave", kind: "required" });
    expect(g.dependents.get("cleave")).toContainEqual(greatCleave);
    expect(g.dependents.get("power-attack")).toContainEqual(greatCleave);
  });
});

describe("equipment search facets on the real catalog", () => {
  const rows = (collection: CollectionId) => pages().filter((e) => e.collection === collection);

  const itemNames = (patch: Partial<ItemFacets>): string[] =>
    searchIndex(
      index.entries,
      {
        ...EMPTY_FILTER,
        collection: "items",
        facets: { ...EMPTY_FACETS, items: { ...EMPTY_FACETS.items, ...patch } },
      },
      5000,
    ).entries.map((e) => e.id);

  const weaponNames = (patch: Partial<WeaponFacets>): string[] =>
    searchIndex(
      index.entries,
      {
        ...EMPTY_FILTER,
        collection: "weapons",
        facets: { ...EMPTY_FACETS, weapons: { ...EMPTY_FACETS.weapons, ...patch } },
      },
      1000,
    ).entries.map((e) => e.id);

  const armorNames = (patch: Partial<ArmorFacets>): string[] =>
    searchIndex(
      index.entries,
      {
        ...EMPTY_FILTER,
        collection: "armors",
        facets: { ...EMPTY_FACETS, armors: { ...EMPTY_FACETS.armors, ...patch } },
      },
      1000,
    ).entries.map((e) => e.id);

  const bitsOf = (collection: "items" | "weapons" | "armors", id: string) =>
    index.entries.find((e) => e.collection === collection && e.id === id)!;

  it("carries the price, slot and magic status each item records", () => {
    for (const entry of rows("items")) {
      const raw = readEntry<Item>("items", entry.id)!;
      expect(entry.itemBits ?? 0, entry.id).toBe(itemSearchBits(raw));
      expect(itemMagic(entry.itemBits ?? 0), entry.id).toBe(isMagicItem(raw));
    }
  });

  it("reads a zero-priced kit as unpriced and a printed waist slot as a belt", () => {
    const byName = (name: string) => rows("items").find((e) => e.name === name)!;
    expect(gearPriceCp(byName("Kit, Wizard's").itemBits ?? 0)).toBeNull();
    expect(itemSlot(byName("Belt of Impossible Action (Vudrani)").itemBits ?? 0)).toBe("belt");
  });

  it("carries the price, proficiency and category each weapon records", () => {
    for (const entry of rows("weapons")) {
      const raw = readEntry<WeaponRef>("weapons", entry.id)!;
      const bits = entry.weaponBits ?? 0;
      expect(gearPriceCp(bits), entry.id).toBe(Math.round(raw.price! * 100));
      expect(weaponProficiency(bits) as string | null, entry.id).toBe(raw.proficiency);
      expect(weaponCategory(bits), entry.id).toBe(raw.category);
    }
  });

  it("carries the price, slot and proficiency each suit of armor records", () => {
    for (const entry of rows("armors")) {
      const raw = readEntry<ArmorRef>("armors", entry.id)!;
      const bits = entry.armorBits ?? 0;
      expect(gearPriceCp(bits), entry.id).toBe(Math.round(raw.price! * 100));
      expect(armorSlot(bits), entry.id).toBe(raw.slot);
      expect(armorProficiency(bits) as string | null, entry.id).toBe(raw.proficiency ?? null);
    }
  });

  it("finds magical rings under 5,000 gp", () => {
    const found = itemNames({ magic: "magic", slot: "ring", max: 5000 });
    expect(found.length).toBeGreaterThan(20);
    expect(found).toContain("ring-of-protection-1");
    expect(found).toContain("ring-of-sustenance");
    expect(found).not.toContain("ring-of-protection-2");
    for (const id of found) {
      const bits = bitsOf("items", id).itemBits ?? 0;
      expect(itemSlot(bits), id).toBe("ring");
      expect(itemMagic(bits), id).toBe(true);
      expect(gearPriceCp(bits)!, id).toBeLessThanOrEqual(500000);
    }
  });

  it("keeps a slotless item out of every body slot", () => {
    const incense = pages().find(
      (e) => e.collection === "items" && e.name === "Spirit Revivification Incense",
    )!;
    expect(itemSlot(incense.itemBits ?? 0)).toBe("slotless");
    expect(itemNames({ slot: "slotless" })).toContain(incense.id);
    expect(itemNames({ slot: "ring" })).not.toContain(incense.id);
  });

  it("separates mundane gear from magic, including a magic item with no aura", () => {
    const rope = pages().find((e) => e.collection === "items" && e.name === "Rope")!;
    expect(itemMagic(rope.itemBits ?? 0)).toBe(false);
    expect(itemNames({ magic: "mundane" })).toContain(rope.id);
    expect(itemNames({ magic: "magic" })).not.toContain(rope.id);
    // A symbiosis implant: no aura or caster level, but a magic-item subtype.
    const antennae = pages().find((e) => e.collection === "items" && e.name === "Antennae")!;
    expect(itemMagic(antennae.itemBits ?? 0)).toBe(true);
    expect(itemNames({ magic: "magic" })).toContain(antennae.id);
  });

  it("treats a free item as priced and an unpriced one as unknown", () => {
    const free = pages().find((e) => e.collection === "items" && e.name === "Hairbrush")!;
    expect(gearPriceCp(free.itemBits ?? 0)).toBe(0);
    expect(itemNames({ max: 0 })).toContain(free.id);

    const unpriced = pages().find((e) => e.collection === "items" && e.name === "Apollyon Ring")!;
    expect(gearPriceCp(unpriced.itemBits ?? 0)).toBeNull();
    expect(itemNames({ max: 500000 })).not.toContain(unpriced.id);
    expect(itemNames({ min: 0 })).not.toContain(unpriced.id);
  });

  it("keeps a fractional price exact", () => {
    const ball = pages().find((e) => e.collection === "items" && e.name === "Ball (2 in)")!;
    expect(gearPriceCp(ball.itemBits ?? 0)).toBe(8);
    expect(itemNames({ max: 0 })).not.toContain(ball.id);
    expect(itemNames({ max: 1 })).toContain(ball.id);
  });

  it("finds martial melee weapons within budget", () => {
    const found = weaponNames({ proficiency: "martial", category: "melee", max: 50 });
    expect(found).toContain("longsword");
    expect(found).toContain("greatsword");
    expect(found).not.toContain("longbow");
    expect(found).not.toContain("khopesh");
    for (const id of found) {
      const bits = bitsOf("weapons", id).weaponBits ?? 0;
      expect(weaponProficiency(bits), id).toBe("martial");
      expect(weaponCategory(bits), id).toBe("melee");
      expect(gearPriceCp(bits)!, id).toBeLessThanOrEqual(5000);
    }
  });

  it("separates simple, martial and exotic weapons", () => {
    expect(weaponNames({ proficiency: "simple" })).toContain("quarterstaff");
    expect(weaponNames({ proficiency: "martial" })).not.toContain("quarterstaff");
    expect(weaponNames({ proficiency: "exotic" })).toContain("khopesh");
  });

  it("separates melee from ranged weapons", () => {
    expect(weaponNames({ category: "ranged" })).toContain("longbow");
    expect(weaponNames({ category: "melee" })).not.toContain("longbow");
  });

  it("finds a free weapon without calling an unpriced one free", () => {
    expect(weaponNames({ max: 0 })).toContain("quarterstaff");
    expect(weaponNames({ max: 0 })).not.toContain("longsword");
  });

  it("separates shields from body armor", () => {
    expect(armorNames({ slot: "shield" })).toContain("tower-shield");
    expect(armorNames({ slot: "shield" })).not.toContain("full-plate");
    expect(armorNames({ slot: "armor" })).toContain("full-plate");
    expect(armorNames({ slot: "armor" })).not.toContain("tower-shield");
  });

  it("matches armor groupings and a price ceiling", () => {
    expect(armorNames({ proficiency: "lightArmor" })).toContain("chain-shirt");
    expect(armorNames({ proficiency: "lightArmor" })).not.toContain("full-plate");
    expect(armorNames({ proficiency: "towerShield" })).toEqual(["tower-shield"]);
    const cheapShields = armorNames({ slot: "shield", max: 10 });
    expect(cheapShields).toContain("buckler");
    expect(cheapShields).toContain("light-steel-shield");
    expect(cheapShields).not.toContain("tower-shield");
  });
});

describe("summon summaries payload", () => {
  it("covers exactly the bestiary ids the summon lists can reach", () => {
    expect(Object.keys(summonPayload.summaries).sort()).toEqual(summonMonsterIds());
  });

  it("stays a summon-list file, not the whole bestiary", () => {
    expect(Object.keys(summonPayload.summaries).length).toBeLessThan(300);
  });

  it("records HP and AC for every reachable creature", () => {
    const missing = Object.entries(summonPayload.summaries)
      .filter(([, summary]) => summary.hp === undefined || summary.ac === undefined)
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it("carries a representative flyer, swimmer, climber, grabber and scent row", () => {
    expect(summonPayload.summaries.eagle).toMatchObject({ hp: 5, ac: 14 });
    expect(summonPayload.summaries.eagle!.capabilities).toContain("fly");
    expect(summonPayload.summaries.dolphin!.capabilities).toContain("swim");
    expect(summonPayload.summaries.spider_giant_spider!.capabilities).toContain("climb");
    expect(summonPayload.summaries.ant_giant_ant!.capabilities).toContain("grab");
    expect(summonPayload.summaries.dog!.capabilities).toContain("scent");
  });
});

describe("feat requirement facets on the real catalog", () => {
  const feats = (patch: Partial<FeatFacets>, query = "") =>
    searchIndex(
      index.entries,
      {
        ...EMPTY_FILTER,
        query,
        collection: "feats",
        facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, ...patch } },
      },
      5000,
    ).entries;

  it("carries every structured prerequisite a feat shard records", () => {
    const rows = pages().filter((entry) => entry.collection === "feats");
    for (const entry of rows) {
      const raw = readEntry<Feat>("feats", entry.id)!;
      expect(entry.featPrereqs, entry.id).toEqual(featPrereqFacts(raw) ?? undefined);
    }
    expect(rows.filter((entry) => entry.featPrereqs !== undefined).length).toBeGreaterThan(1000);
  });

  it("finds the feats that require Power Attack", () => {
    const found = feats({ prereq: "power-attack" });
    const ids = found.map((entry) => entry.id);
    expect(ids).toContain("cleave");
    expect(ids).toContain("improved-sunder");
    for (const entry of found) {
      const facts = entry.featPrereqs!;
      expect(
        facts.required.includes("power-attack") ||
          facts.anyOf.some((group) => group.includes("power-attack")),
        entry.id,
      ).toBe(true);
    }
  });

  it("matches either alternative in an any-one group", () => {
    for (const id of ["catch-off-guard", "throw-anything"]) {
      expect(
        feats({ prereq: id }).map((entry) => entry.id),
        id,
      ).toContain("improvised-weapon-mastery");
    }
  });

  it("matches a recorded BAB minimum at or below the boundary", () => {
    const atOne = feats({ bab: 1 }).map((entry) => entry.id);
    expect(atOne).toContain("cleave");
    expect(atOne).not.toContain("great-cleave");
    const atFour = feats({ bab: 4 });
    expect(atFour.map((entry) => entry.id)).toContain("great-cleave");
    for (const entry of atFour) {
      expect(entry.featPrereqs?.bab, entry.id).toBeLessThanOrEqual(4);
    }
  });

  it("matches one of several ability requirements and its threshold", () => {
    const strength = feats({ ability: "str", abilityMax: 13 }).map((entry) => entry.id);
    expect(strength).toContain("cleave");
    expect(strength).not.toContain("two-weapon-fighting");
    const dexterity = feats({ ability: "dex", abilityMax: 14 }).map((entry) => entry.id);
    expect(dexterity).not.toContain("two-weapon-fighting");
    expect(feats({ ability: "dex", abilityMax: 15 }).map((entry) => entry.id)).toContain(
      "two-weapon-fighting",
    );
    // Whirlwind Attack records both Dexterity 13 and Intelligence 13.
    expect(feats({ ability: "dex", abilityMax: 13 }).map((entry) => entry.id)).toContain(
      "whirlwind-attack",
    );
    expect(feats({ ability: "int", abilityMax: 13 }).map((entry) => entry.id)).toContain(
      "whirlwind-attack",
    );
  });

  it("never matches a requirement recorded only in prose", () => {
    // Aberrant Tumor's shard states "Aberrant bloodline." and carries no structured facts.
    const tumor = pages().find(
      (entry) => entry.collection === "feats" && entry.id === "aberrant-tumor",
    );
    expect(tumor?.featPrereqs).toBeUndefined();
    expect(feats({ bab: 17 }).map((entry) => entry.id)).not.toContain("aberrant-tumor");
    expect(feats({ ability: "str", abilityMax: 30 }).map((entry) => entry.id)).not.toContain(
      "aberrant-tumor",
    );
  });

  it("combines the requirement filters with a name", () => {
    expect(
      feats({ prereq: "power-attack", bab: 1, ability: "str", abilityMax: 13 }, "cleave").map(
        (entry) => entry.id,
      ),
    ).toEqual(["cleave"]);
  });
});

describe("class-option class and level facets on the real catalog", () => {
  const options = (patch: Partial<ClassOptionFacets>) =>
    searchIndex(
      index.entries,
      {
        ...EMPTY_FILTER,
        collection: "class-options",
        facets: {
          ...EMPTY_FACETS,
          "class-options": { ...EMPTY_FACETS["class-options"], ...patch },
        },
      },
      5000,
    ).entries;

  it("carries the owning classes and recorded level on every row", () => {
    for (const entry of index.entries.filter((row) => row.collection === "class-options")) {
      const page = readEntry<ClassOptionEntry>("class-options", entry.id)!;
      expect(entry.optionClasses, entry.id).toEqual([...optionClasses(page)]);
      if (entry.anchor === undefined) {
        expect(entry.optionLevel, entry.id).toBe(optionMinimumLevel(page));
      } else {
        const section = page.sections.find((candidate) => candidate.id === entry.anchor);
        expect(entry.optionLevel, entry.id).toBe(
          section === undefined ? undefined : sectionLevel(section),
        );
      }
      for (const tag of entry.optionClasses ?? []) {
        expect(index.classNames[tag], `${entry.id} ${tag}`).toBeDefined();
      }
    }
  });

  it("finds a class's own options and no other class's", () => {
    const sorcerer = options({ classTag: "sorcerer" }).map((entry) => entry.id);
    expect(sorcerer).toContain("aberrant-sorcerer-bloodline");
    expect(sorcerer).not.toContain("air-domain");
    const wizard = options({ classTag: "wizard" }).map((entry) => entry.id);
    expect(wizard).toContain("abjuration-school");
    expect(wizard).not.toContain("aberrant-sorcerer-bloodline");
  });

  it("finds a shared option from each applicable class", () => {
    for (const classTag of ["cavalier", "samurai"]) {
      expect(
        options({ classTag }).map((entry) => entry.id),
        classTag,
      ).toContain("order-of-the-asp");
    }
    for (const classTag of ["barbarian", "barbarianUnchained", "skald"]) {
      expect(
        options({ classTag }).map((entry) => entry.id),
        classTag,
      ).toContain("abyssal-blood");
    }
  });

  it("keeps samurai-only orders away from cavaliers", () => {
    const cavalier = options({ classTag: "cavalier" }).map((entry) => entry.id);
    const samurai = options({ classTag: "samurai" }).map((entry) => entry.id);
    for (const id of [
      "ronin",
      "order-of-the-warrior",
      "order-of-the-eclipse",
      "order-of-the-songbird",
    ]) {
      expect(samurai, id).toContain(id);
      expect(cavalier, id).not.toContain(id);
    }
  });

  it("offers cleric domains to inquisitors but not cleric subdomains", () => {
    const inquisitor = options({ classTag: "inquisitor" }).map((entry) => entry.id);
    expect(inquisitor).toContain("air-domain");
    expect(inquisitor).toContain("anger");
    expect(inquisitor).not.toContain("cloud-subdomain");
  });

  it("reads a page's level from powers left unstamped as sections", () => {
    const abyssal = pages().find(
      (entry) => entry.collection === "class-options" && entry.id === "abyssal-sorcerer-bloodline",
    );
    expect(abyssal?.optionLevel).toBe(1);
    expect(options({ kind: "Sorcerer bloodline", level: 1 }).map((entry) => entry.id)).toContain(
      "abyssal-sorcerer-bloodline",
    );
  });

  it("finds cavalier orders at their first recorded power level", () => {
    const orders = options({ kind: "Cavalier order", classTag: "cavalier", level: 2 });
    expect(orders.map((entry) => entry.id)).toContain("order-of-the-dragon");
  });

  it("keeps a later power's own level instead of the page's lower one", () => {
    const key = (entry: IndexEntry) => `${entry.id}#${entry.anchor ?? ""}`;
    const levelOne = options({ classTag: "cleric", level: 1 }).map(key);
    expect(levelOne).toContain("cloud-subdomain#");
    expect(levelOne).not.toContain("cloud-subdomain#thundercloud");
    const levelEight = options({ classTag: "cleric", level: 8 }).map(key);
    expect(levelEight).toContain("cloud-subdomain#thundercloud");
  });

  it("leaves an entry with no recorded level out of a level filter", () => {
    const cackle = pages().find(
      (entry) => entry.collection === "class-options" && entry.id === "cackle",
    );
    expect(cackle?.optionLevel).toBeUndefined();
    expect(options({ level: 20 }).map((entry) => entry.id)).not.toContain("cackle");
    expect(options({ classTag: "witch" }).map((entry) => entry.id)).toContain("cackle");
  });

  it("combines kind, class and level", () => {
    const rows = options({ kind: "Cleric subdomain", classTag: "cleric", level: 1 });
    const combined = rows.map((entry) => `${entry.id}#${entry.anchor ?? ""}`);
    expect(combined).toContain("cloud-subdomain#");
    expect(combined).not.toContain("cloud-subdomain#thundercloud");
    for (const entry of rows) {
      expect(entry.facet.startsWith("Cleric subdomain"), entry.id).toBe(true);
      expect(entry.optionLevel, entry.id).toBeLessThanOrEqual(1);
    }
  });

  it("counts kinds under the chosen class and level without losing the kind list", () => {
    const counts = optionKindCounts(index.entries, { classTag: "cleric", level: 1 });
    expect(counts.find((kind) => kind.label === "Cleric subdomain")?.count).toBeGreaterThan(0);
    expect(counts.find((kind) => kind.label === "Witch hex")?.count).toBe(0);
    expect(counts.map((kind) => kind.label)).toContain("Witch hex");
  });

  it("offers every class that owns a kind, with page counts", () => {
    const orders = optionClassChoices(index.entries, "Cavalier order", index.classNames);
    expect(orders.map((choice) => choice.tag)).toEqual(["cavalier", "samurai"]);
    for (const choice of orders) expect(choice.count).toBeGreaterThan(0);
    expect(optionLevelChoices(index.entries)).toEqual(
      [...optionLevelChoices(index.entries)].sort((a, b) => a - b),
    );
    expect(optionLevelChoices(index.entries)).toContain(8);
  });
});
