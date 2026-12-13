import { describe, expect, it } from "bun:test";

import {
  countByCollection,
  EMPTY_FILTER,
  featTypeCounts,
  matchRank,
  optionKindCounts,
  searchIndex,
  type SearchFilter,
} from "../src/model/search.js";
import {
  EMPTY_FACETS,
  keepFacets,
  spellBasis,
  spellClassChoices,
  spellLevelChoices,
  spellRowLevels,
  type SpellFacets,
} from "../src/model/searchFacets.js";
import type { ClassLevel, IndexEntry } from "../src/shared/indexCodec.js";

function spell(name: string, level: number): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "spells",
    facet: "",
    level,
  };
}

function classed(name: string, level: number, classLevels: ClassLevel[]): IndexEntry {
  return { ...spell(name, level), classLevels };
}

const spellsWith = (patch: Partial<SpellFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "spells",
  facets: { ...EMPTY_FACETS, spells: { ...EMPTY_FACETS.spells, ...patch } },
});

function feat(name: string): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "feats",
    facet: "",
    level: -1,
  };
}

const ENTRIES: IndexEntry[] = [
  spell("Fireball", 3),
  spell("Delayed Blast Fireball", 7),
  spell("Fire Shield", 4),
  spell("Wall of Fire", 4),
  spell("Mirror Image", 2),
  spell("Wall of Mirrors", 5),
  feat("Fireball Focus"),
  { id: "shaken", name: "Shaken", collection: "conditions", facet: "Condition", level: -1 },
];

const filter = (overrides: Partial<SearchFilter>): SearchFilter => ({
  ...EMPTY_FILTER,
  ...overrides,
});

describe("matchRank", () => {
  it("ranks exact, prefix, word-boundary, then mid-word", () => {
    expect(matchRank("Fire", "fire")).toBe(0);
    expect(matchRank("Fireball", "fire")).toBe(1);
    expect(matchRank("Wall of Fire", "fire")).toBe(2);
    expect(matchRank("Bonfire", "fire")).toBe(3);
  });

  it("treats punctuation as a word boundary", () => {
    expect(matchRank("Cure Light Wounds, Mass", "mass")).toBe(2);
    expect(matchRank("Summon Monster (Greater)", "greater")).toBe(2);
  });

  it("returns -1 for a miss", () => {
    expect(matchRank("Fireball", "acid")).toBe(-1);
  });

  it("ignores hyphens and apostrophes, so a player needn't type them", () => {
    expect(matchRank("Take 5-Foot Step", "5 foot step")).toBe(2);
    expect(matchRank("Take 5-Foot Step", "5-foot")).toBe(2);
    expect(matchRank("Summon Nature's Ally I", "natures ally")).toBe(2);
    expect(matchRank("Combat Actions (AoO)", "aoo")).toBe(2);
  });
});

describe("searchIndex", () => {
  it("puts prefix matches ahead of word-boundary ones, then groups and levels", () => {
    const { entries } = searchIndex(ENTRIES, filter({ query: "fire" }), 50);
    expect(entries.map((e) => e.name)).toEqual([
      // rank 1 (prefix): spells before feats, then by level
      "Fireball",
      "Fire Shield",
      "Fireball Focus",
      // rank 2 (word boundary)
      "Wall of Fire",
      "Delayed Blast Fireball",
    ]);
  });

  it("ranks before it groups by collection", () => {
    const { entries } = searchIndex(ENTRIES, filter({ query: "fireball" }), 50);
    // Both "Fireball" (spell) and "Fireball Focus" (feat) are prefix matches, but
    // the exact one wins the rank outright.
    expect(entries[0]?.name).toBe("Fireball");
    expect(entries[1]?.name).toBe("Fireball Focus");
  });

  it("filters by collection", () => {
    const { entries, total } = searchIndex(
      ENTRIES,
      filter({ query: "fire", collection: "feats" }),
      50,
    );
    expect(total).toBe(1);
    expect(entries.map((e) => e.name)).toEqual(["Fireball Focus"]);
  });

  it("filters by spell level", () => {
    const { entries } = searchIndex(ENTRIES, spellsWith({ level: 4 }), 50);
    expect(entries.map((e) => e.name)).toEqual(["Fire Shield", "Wall of Fire"]);
  });

  it("filters feats by a whole tag, not a tag that merely contains it", () => {
    const feats: IndexEntry[] = [
      { ...feat("Power Attack"), facet: "Combat, Offensive" },
      { ...feat("Combat Stamina"), facet: "Combat Trick" },
      { ...feat("Boar Style"), facet: "Combat, Style, Combat Trick" },
      { ...feat("Toughness"), facet: "General, Defensive" },
    ];
    const { entries } = searchIndex(
      feats,
      {
        ...EMPTY_FILTER,
        collection: "feats",
        facets: { ...EMPTY_FACETS, feats: { type: "Combat" } },
      },
      50,
    );
    expect(entries.map((e) => e.name)).toEqual(["Boar Style", "Power Attack"]);
    expect(featTypeCounts(feats)).toEqual([
      { featType: "Combat", count: 2 },
      { featType: "Style", count: 1 },
    ]);
  });

  it("filters class options by kind, keeping the powers inside that kind's pages", () => {
    const option = (name: string, facet: string, anchor?: string): IndexEntry => ({
      id: "aberrant",
      name,
      collection: "class-options",
      facet,
      level: -1,
      ...(anchor ? { anchor } : {}),
    });
    const options: IndexEntry[] = [
      option("Aberrant", "Sorcerer bloodline"),
      option("Acidic Ray (Sp)", "Sorcerer bloodline: Aberrant · 1st level", "acidic-ray"),
      option("Aberrant", "Eidolon subtype"),
      option("Acid Bomb", "Alchemist discovery · Other Bomb Discoveries"),
    ];
    const bloodlines = filter({
      collection: "class-options",
      facets: { ...EMPTY_FACETS, "class-options": { kind: "Sorcerer bloodline" } },
    });
    expect(searchIndex(options, bloodlines, 50).entries.map((e) => e.name)).toEqual([
      "Aberrant",
      "Acidic Ray (Sp)",
    ]);
    expect(optionKindCounts(options)).toEqual([
      { label: "Alchemist discovery", plural: "Alchemist discoveries", count: 1 },
      { label: "Eidolon subtype", plural: "Eidolon subtypes", count: 1 },
      { label: "Sorcerer bloodline", plural: "Sorcerer bloodlines", count: 1 },
    ]);
  });

  it("caps the rendered slice but reports the true total", () => {
    const { entries, total } = searchIndex(ENTRIES, filter({ query: "fire" }), 2);
    expect(entries).toHaveLength(2);
    expect(total).toBe(5);
  });

  it("browses everything in collection then level then name order when the query is empty", () => {
    const { entries } = searchIndex(ENTRIES, EMPTY_FILTER, 50);
    expect(entries).toHaveLength(ENTRIES.length);
    expect(entries[0]?.name).toBe("Mirror Image");
    expect(entries.at(-1)?.name).toBe("Shaken");
  });

  it("is case-insensitive and ignores surrounding whitespace", () => {
    const { total } = searchIndex(ENTRIES, filter({ query: "  FIREBALL " }), 50);
    expect(total).toBe(3);
  });

  it("puts a rules page first among equals and a section inside one last", () => {
    const charge: IndexEntry[] = [
      {
        id: "s",
        name: "Holding the Charge",
        collection: "rules",
        facet: "",
        level: -1,
        anchor: "h",
      },
      { id: "f", name: "Spirited Charge", collection: "feats", facet: "", level: -1 },
      { id: "r", name: "Charge", collection: "rules", facet: "", level: -1 },
      { id: "i", name: "Charge", collection: "items", facet: "", level: -1 },
      { id: "t", name: "The Charge", collection: "rules", facet: "", level: -1 },
    ];
    const { entries } = searchIndex(charge, filter({ query: "charge" }), 50);
    expect(entries.map((e) => e.id)).toEqual(["r", "i", "t", "f", "s"]);
  });
});

describe("countByCollection / spellLevelChoices", () => {
  it("counts per collection, leaving sections out of their page's count", () => {
    expect(countByCollection(ENTRIES)).toEqual({ spells: 6, feats: 1, conditions: 1 });
    const page: IndexEntry = { id: "r", name: "Charge", collection: "rules", facet: "", level: -1 };
    expect(countByCollection([page, { ...page, name: "Holding", anchor: "h" }])).toEqual({
      rules: 1,
    });
  });

  it("lists the spell levels present, ascending", () => {
    expect(spellLevelChoices(ENTRIES)).toEqual([2, 3, 4, 5, 7]);
  });

  it("includes levels only a class list reaches", () => {
    const rows = [classed("Odd", 3, [["druid", 0]]), spell("Plain", 5)];
    expect(spellLevelChoices(rows)).toEqual([0, 3, 5]);
  });
});

const NAMES = { wizard: "Wizard", summoner: "Summoner", summonerUnchained: "Summoner (Unchained)" };

// Haste's real shape: generic level 3, but summoner lists it at 2.
const CLASSED: IndexEntry[] = [
  classed("Haste", 3, [
    ["summoner", 2],
    ["summonerUnchained", 3],
    ["wizard", 3],
  ]),
  classed("Mage Hand", 0, [["wizard", 0]]),
  classed("Mirror Image", 2, [
    ["summonerUnchained", 1],
    ["wizard", 2],
  ]),
  classed("Cure Light Wounds", 1, [["cleric", 1]]),
  // Domain-only: no class lists it, so its general level is all there is.
  spell("Bolt of Glory", 6),
  feat("Haste Focus"),
];

const names = (f: SearchFilter) => searchIndex(CLASSED, f, 50).entries.map((e) => e.name);

describe("spell class and level facets", () => {
  it("filters on the selected class's own level, not the generic one", () => {
    expect(names(spellsWith({ class: "summoner", level: 2 }))).toEqual(["Haste"]);
    expect(names(spellsWith({ class: "wizard", level: 3 }))).toEqual(["Haste"]);
    expect(names(spellsWith({ class: "wizard", level: 2 }))).toEqual(["Mirror Image"]);
  });

  it("finds a spell at any level a class lists it when no class is chosen", () => {
    expect(names(spellsWith({ level: 2 }))).toEqual(["Haste", "Mirror Image"]);
    expect(names(spellsWith({ level: 3 }))).toEqual(["Haste"]);
  });

  it("lists a spell once however many classes list it at the level", () => {
    const hits = searchIndex(CLASSED, spellsWith({ level: 3 }), 50).entries;
    expect(hits.filter((e) => e.name === "Haste")).toHaveLength(1);
  });

  it("tells unchained and original variants apart", () => {
    expect(names(spellsWith({ class: "summonerUnchained", level: 2 }))).toEqual([]);
    expect(names(spellsWith({ class: "summonerUnchained", level: 3 }))).toEqual(["Haste"]);
    expect(names(spellsWith({ class: "summoner", level: 3 }))).toEqual([]);
  });

  it("matches a cantrip on its class's own level 0", () => {
    expect(names(spellsWith({ class: "wizard", level: 0 }))).toEqual(["Mage Hand"]);
    expect(names(spellsWith({ level: 0 }))).toEqual(["Mage Hand"]);
  });

  it("falls back to the general level for a spell no class lists, but only with no class chosen", () => {
    expect(names(spellsWith({ level: 6 }))).toEqual(["Bolt of Glory"]);
    expect(names(spellsWith({ class: "wizard" }))).not.toContain("Bolt of Glory");
  });

  it("matches nothing for a class with no spells, or no spells at that level", () => {
    expect(names(spellsWith({ class: "paladin" }))).toEqual([]);
    expect(names(spellsWith({ class: "wizard", level: 9 }))).toEqual([]);
    expect(names(spellsWith({ class: "cleric", level: 0 }))).toEqual([]);
  });

  it("sorts a chosen class's list by that class's level", () => {
    const rows = [
      classed("Late", 1, [["wizard", 5]]),
      classed("Early", 9, [["wizard", 1]]),
      classed("Middle", 9, [["wizard", 3]]),
    ];
    const sorted = searchIndex(rows, spellsWith({ class: "wizard" }), 50).entries;
    expect(sorted.map((e) => e.name)).toEqual(["Early", "Middle", "Late"]);
  });

  it("ignores the spell facets while another collection is selected", () => {
    const f: SearchFilter = {
      ...spellsWith({ class: "wizard", level: 9 }),
      collection: "feats",
    };
    expect(names(f)).toEqual(["Haste Focus"]);
  });

  it("clears spell facets on leaving Spells and keeps them while staying", () => {
    const state = spellsWith({ class: "wizard", level: 3 }).facets;
    expect(keepFacets(state, "spells").spells).toEqual({ class: "wizard", level: 3 });
    expect(keepFacets(state, "feats").spells).toEqual({ class: null, level: null });
    expect(keepFacets(state, null).spells).toEqual({ class: null, level: null });
  });

  it("orders class choices by display name, capitalizing an unnamed tag", () => {
    expect(spellClassChoices(["wizard", "summonerUnchained", "adept"], NAMES)).toEqual([
      { tag: "adept", name: "Adept" },
      { tag: "summonerUnchained", name: "Summoner (Unchained)" },
      { tag: "wizard", name: "Wizard" },
    ]);
  });
});

describe("spellRowLevels / spellBasis", () => {
  const haste = CLASSED[0]!;
  const text = (parts: { text: string }[]) => parts.map((p) => p.text);

  it("shows only the chosen class's level, prominently", () => {
    expect(spellRowLevels(haste, { class: "summoner", level: null }, NAMES)).toEqual([
      { text: "summoner 2", emphasis: true },
    ]);
  });

  it("names the unchained variant in full", () => {
    expect(text(spellRowLevels(haste, { class: "summonerUnchained", level: null }, NAMES))).toEqual(
      ["summoner (unchained) 3"],
    );
  });

  it("leads with the classes at the chosen level when none is chosen", () => {
    const parts = spellRowLevels(haste, { class: null, level: 3 }, NAMES);
    expect(parts).toEqual([
      { text: "summoner (unchained) 3", emphasis: true },
      { text: "wizard 3", emphasis: true },
      { text: "summoner 2", emphasis: false },
    ]);
  });

  it("folds a long class list into a count", () => {
    const wide = classed(
      "Wide",
      1,
      ["a", "b", "c", "d", "e", "f"].map((tag): ClassLevel => [tag, 1]),
    );
    const parts = spellRowLevels(wide, EMPTY_FACETS.spells, {});
    expect(parts).toHaveLength(5);
    expect(parts[4]?.text).toBe("+2 more");
  });

  it("shows the general level for a spell no class lists", () => {
    expect(text(spellRowLevels(CLASSED[4]!, EMPTY_FACETS.spells, NAMES))).toEqual(["level 6"]);
  });

  it("states which level the results are filtered on", () => {
    expect(spellBasis({ class: null, level: null }, NAMES)).toBeNull();
    expect(spellBasis({ class: null, level: 2 }, NAMES)).toContain("any class lists at level 2");
    expect(spellBasis({ class: "summonerUnchained", level: 2 }, NAMES)).toBe(
      "Spells on the summoner (unchained) list at summoner (unchained) level 2.",
    );
    expect(spellBasis({ class: "wizard", level: null }, NAMES)).toContain("ordered by its wizard");
  });
});
