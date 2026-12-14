import { describe, expect, it } from "bun:test";
import type { SpellAction } from "@pf1/schema";

import {
  countByCollection,
  EMPTY_FILTER,
  explainEmptyResults,
  featTypeCounts,
  matchRank,
  optionKindCounts,
  searchIndex,
  type SearchFilter,
} from "../src/model/search.js";
import {
  featAbilityChoices,
  featAbilityMinChoices,
  featBabChoices,
  featPrereqChoices,
  featRowFacts,
  keepFacets,
  optionClassChoices,
  optionLevelChoices,
  optionRowFacts,
  spellBasis,
  spellClassChoices,
  spellLevelChoices,
  spellRowLevels,
  EMPTY_FACETS,
  type ClassOptionFacets,
  type FeatFacets,
  type SpellFacets,
} from "../src/model/searchFacets.js";
import type { ClassLevel, IndexEntry } from "../src/shared/indexCodec.js";
import {
  armorSearchBits,
  itemSearchBits,
  weaponSearchBits,
  type ArmorFacets,
  type ItemFacets,
  type WeaponFacets,
} from "../src/shared/gearFacets.js";
import { monsterSearchBits, type MonsterFacets } from "../src/shared/monsterFacets.js";
import { spellSearchBits } from "../src/shared/spellFacets.js";
import { parseSearchQuery, searchHref } from "../src/model/searchUrl.js";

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

function page(
  collection: IndexEntry["collection"],
  name: string,
  id = name.toLowerCase().replace(/\W+/g, "-"),
  anchor?: string,
): IndexEntry {
  return { id, name, collection, facet: "", level: -1, ...(anchor ? { anchor } : {}) };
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

const SPOKEN: IndexEntry[] = [
  spell("Restoration", 4),
  spell("Restoration, Greater", 4),
  spell("Restoration, Lesser", 2),
  spell("Invisibility", 2),
  spell("Invisibility, Greater", 4),
  page(
    "class-options",
    "Greater Invisibility (major)",
    "trickery-warpriest-blessing",
    "greater-invisibility-major",
  ),
  spell("Cure Light Wounds", 1),
  spell("Cure Light Wounds, Mass", 5),
  spell("Bull's Strength", 2),
  spell("Bull's Strength, Mass", 6),
  spell("Summon Monster II", 2),
  spell("Summon Monster III", 3),
  page("rules", "Take 5-Foot Step", "take-5-foot-step"),
  spell("Fireball", 3),
  spell("Delayed Blast Fireball", 7),
  spell("Magic Missile", 1),
  page("rules", "Damage Reduction", "damage-reduction"),
  page("rules", "Damage Reduction (DR)", "common-terms", "damage-reduction-dr"),
  page("rules", "Drag", "drag"),
  page("rules", "Attacks of Opportunity", "attacks-of-opportunity"),
  page("rules", "Combat Actions (AoO)", "combat-actions-aoo"),
  page(
    "rules",
    "Combat Maneuver Defense",
    "special-attacks-combat-maneuvers",
    "combat-maneuver-defense",
  ),
  page("rules", "Combat Maneuver Defense (CMD)", "common-terms", "combat-maneuver-defense-cmd"),
  page("rules", "CMB and CMD", "cmb-and-cmd"),
  page("rules", "Two-Weapon Fighting", "two-weapon-fighting"),
  feat("Two-Weapon Fighting"),
  page("rules", "Stealth", "stealth"),
  feat("Sneaking Critical"),
  page("class-options", "Sneak Attack (Ex)", "order-of-the-blossom", "sneak-attack-ex"),
  page("rules", "Spell Resistance", "special-abilities-spell-resistance"),
  page("rules", "Spell Resistance (SR)", "common-terms", "spell-resistance-sr"),
  spell("Spell Resistance", 5),
  page("rules", "Akhana (SR 23)", "akhana-sr-23"),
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
        facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, type: "Combat" } },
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
      facets: {
        ...EMPTY_FACETS,
        "class-options": { ...EMPTY_FACETS["class-options"], kind: "Sorcerer bloodline" },
      },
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
      ...spellsWith({ class: "wizard", level: 9, school: "evo", time: "minute", save: "will" }),
      collection: "feats",
    };
    expect(names(f)).toEqual(["Haste Focus"]);
  });

  it("clears spell facets on leaving Spells and keeps them while staying", () => {
    const selection = {
      class: "wizard",
      level: 3,
      school: "evo",
      time: "minute",
      save: "will",
    } as const;
    const state = spellsWith(selection).facets;
    expect(keepFacets(state, "spells").spells).toEqual(selection);
    expect(keepFacets(keepFacets(state, "feats"), "spells").spells).toEqual(EMPTY_FACETS.spells);
    expect(keepFacets(state, null).spells).toEqual(EMPTY_FACETS.spells);
  });

  it("orders class choices by display name, capitalizing an unnamed tag", () => {
    expect(spellClassChoices(["wizard", "summonerUnchained", "adept"], NAMES)).toEqual([
      { tag: "adept", name: "Adept" },
      { tag: "summonerUnchained", name: "Summoner (Unchained)" },
      { tag: "wizard", name: "Wizard" },
    ]);
  });
});

describe("spell action facets", () => {
  const row = (name: string, actions: SpellAction[]) => ({
    ...classed(name, 3, [["wizard", 3]]),
    spellBits: spellSearchBits({ actions }),
  });

  it("does not infer a casting time or No save when actions are absent or incomplete", () => {
    const rows = [
      row("Known", [{ id: "1", activation: { type: "standard" }, save: { type: "none" } }]),
      row("Missing", []),
      row("Incomplete", [{ id: "1", activation: { type: "unknown" }, save: {} }]),
      row("Conditional", [{ id: "1", save: { type: "none", description: "none; see text" } }]),
    ];
    for (const patch of [{ time: "standard" }, { save: "none" }] as const) {
      expect(searchIndex(rows, spellsWith(patch), 50).entries.map((r) => r.name)).toEqual([
        "Known",
      ]);
    }
    expect(
      searchIndex(rows, spellsWith({ save: "special" }), 50).entries.map((r) => r.name),
    ).toEqual(["Conditional"]);
  });

  it("relaxes only the incompatible save while retaining name, class, level and time", () => {
    const rows = [
      row("Hold Person", [{ id: "1", activation: { type: "standard" }, save: { type: "will" } }]),
      row("Hold Person, Slow", [
        { id: "1", activation: { type: "minute" }, save: { type: "ref" } },
      ]),
    ];
    const filter = spellQuery("hold person", {
      class: "wizard",
      level: 3,
      time: "standard",
      save: "ref",
    });
    const empty = explainEmptyResults(rows, filter, NAMES);
    expect(empty.message).toContain("Reflex save");
    const clearSave = empty.actions.find((action) => action.label === "Clear Reflex");
    expect(clearSave?.filter.facets.spells).toEqual({ ...filter.facets.spells, save: null });
    expect(searchIndex(rows, clearSave!.filter, 50).entries.map((r) => r.name)).toEqual([
      "Hold Person",
    ]);
  });
});

describe("spellRowLevels / spellBasis", () => {
  const haste = CLASSED[0]!;
  const text = (parts: { text: string }[]) => parts.map((p) => p.text);

  it("shows only the chosen class's level, prominently", () => {
    expect(spellRowLevels(haste, { ...EMPTY_FACETS.spells, class: "summoner" }, NAMES)).toEqual([
      { text: "summoner 2", emphasis: true },
    ]);
  });

  it("names the unchained variant in full", () => {
    expect(
      text(spellRowLevels(haste, { ...EMPTY_FACETS.spells, class: "summonerUnchained" }, NAMES)),
    ).toEqual(["summoner (unchained) 3"]);
  });

  it("leads with the classes at the chosen level when none is chosen", () => {
    const parts = spellRowLevels(haste, { ...EMPTY_FACETS.spells, level: 3 }, NAMES);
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
    expect(spellBasis(EMPTY_FACETS.spells, NAMES)).toBeNull();
    expect(spellBasis({ ...EMPTY_FACETS.spells, level: 2 }, NAMES)).toContain(
      "any class lists at level 2",
    );
    expect(
      spellBasis({ ...EMPTY_FACETS.spells, class: "summonerUnchained", level: 2 }, NAMES),
    ).toBe("Spells on the summoner (unchained) list at summoner (unchained) level 2.");
    expect(spellBasis({ ...EMPTY_FACETS.spells, class: "wizard" }, NAMES)).toContain(
      "ordered by its wizard",
    );
  });
});

describe("matchRank for spoken names, numbers and typos", () => {
  it("ranks all query words present in any order below contiguous matches", () => {
    expect(matchRank("Restoration, Lesser", "lesser restoration")).toBe(4);
    expect(matchRank("Invisibility, Greater", "greater invisibility")).toBe(4);
    expect(matchRank("Cure Light Wounds, Mass", "mass cure light wounds")).toBe(4);
    expect(matchRank("Bull's Strength", "strength bull")).toBe(4);
  });

  it("joins split words and reads a number as a spell suffix", () => {
    expect(matchRank("Fireball", "fire ball")).toBe(0);
    expect(matchRank("Take 5-Foot Step", "5 ft step")).toBe(2);
    expect(matchRank("Summon Monster III", "summon monster 3")).toBe(4);
    expect(matchRank("Summon Monster II", "summon monster 3")).toBe(-1);
  });

  it("recovers slips only on long words, below exact matches", () => {
    expect(matchRank("Magic Missle", "magic missle")).toBe(0);
    expect(matchRank("Magic Missile", "magic missle")).toBe(6);
    expect(matchRank("Fireball", "fyre")).toBe(-1);
  });

  it("treats apostrophes as absent in every mode", () => {
    expect(matchRank("Bull's Strength", "bulls strength")).toBe(0);
    expect(matchRank("Bull's Strength", "bull strength")).toBe(4);
  });
});

const spoken = (query: string, overrides: Partial<SearchFilter> = {}): IndexEntry[] =>
  searchIndex(SPOKEN, filter({ query, ...overrides }), 50).entries;

const spokenNames = (query: string, overrides: Partial<SearchFilter> = {}): string[] =>
  spoken(query, overrides).map((entry) => entry.name);

describe("searchIndex for spoken names, shorthand and typos", () => {
  it("finds a spell whose book name puts the adjective second", () => {
    expect(spokenNames("lesser restoration")).toEqual(["Restoration, Lesser"]);
    expect(spokenNames("greater invisibility")).toEqual([
      "Greater Invisibility (major)",
      "Invisibility, Greater",
    ]);
    expect(spokenNames("mass cure light wounds")).toEqual(["Cure Light Wounds, Mass"]);
    expect(spokenNames("strength bull")).toEqual(["Bull's Strength", "Bull's Strength, Mass"]);
  });

  it("puts the exact spell ahead of a name that merely contains it", () => {
    const names = spokenNames("fire ball");
    expect(names[0]).toBe("Fireball");
    expect(names.indexOf("Fireball")).toBeLessThan(names.indexOf("Delayed Blast Fireball"));
  });

  it("reads a bare number as a roman-numeral spell suffix and no other number", () => {
    expect(spokenNames("summon monster 3")).toEqual(["Summon Monster III"]);
    expect(spokenNames("summon monster 3")).not.toContain("Summon Monster II");
  });

  it("expands 5 ft to Take 5-Foot Step", () => {
    expect(spokenNames("5 ft step")).toEqual(["Take 5-Foot Step"]);
  });

  it("puts table shorthand ahead of unrelated substrings", () => {
    expect(spokenNames("CLW")[0]).toBe("Cure Light Wounds");
    expect(spokenNames("DR")[0]).toBe("Damage Reduction");
    expect(spokenNames("DR")).toContain("Damage Reduction (DR)");
    expect(spokenNames("DR").indexOf("Drag")).toBeGreaterThan(0);
    expect(spokenNames("SR")[0]).toBe("Spell Resistance");
    expect(spokenNames("CMD")[0]).toBe("Combat Maneuver Defense");
    expect(spokenNames("AoO")[0]).toBe("Attacks of Opportunity");
    expect(spokenNames("AoO").indexOf("Combat Actions (AoO)")).toBeGreaterThan(0);
    expect(spokenNames("TWF")).toEqual(["Two-Weapon Fighting", "Two-Weapon Fighting"]);
  });

  it("adds a related term without losing the literal names", () => {
    const names = spokenNames("sneak");
    expect(names).toContain("Stealth");
    expect(names).toContain("Sneak Attack (Ex)");
    expect(names.indexOf("Sneak Attack (Ex)")).toBeLessThan(names.indexOf("Stealth"));
  });

  it("recovers a one-letter slip below strong matches", () => {
    expect(spokenNames("magic missle")).toEqual(["Magic Missile"]);
    expect(matchRank("Magic Missile", "magic missle")).toBe(6);
    expect(matchRank("Magic Missle", "magic missle")).toBe(0);
  });

  it("returns nothing for nonsense", () => {
    const { entries, total } = searchIndex(SPOKEN, filter({ query: "asdfqwerzxcv" }), 50);
    expect(entries).toEqual([]);
    expect(total).toBe(0);
  });

  it("keeps a Spells-only filter through reordered matches and aliases", () => {
    const spells = searchIndex(
      SPOKEN,
      filter({ query: "mass cure light wounds", collection: "spells" }),
      50,
    );
    expect(spells.entries.map((e) => e.name)).toEqual(["Cure Light Wounds, Mass"]);
    expect(spells.total).toBe(1);
    const dr = searchIndex(SPOKEN, filter({ query: "DR", collection: "spells" }), 50);
    expect(dr.entries).toEqual([]);
  });

  it("reports the true total when a reordered match is capped", () => {
    const { entries, total } = searchIndex(SPOKEN, filter({ query: "restoration" }), 1);
    expect(entries).toHaveLength(1);
    expect(total).toBe(3);
  });

  it("never lists an entry twice for a multi-target alias", () => {
    const keys = spoken("TWF").map((e) => `${e.collection}/${e.id}/${e.anchor ?? ""}`);
    expect(new Set(keys).size).toBe(keys.length);
    const srKeys = spoken("SR").map((e) => `${e.collection}/${e.id}/${e.anchor ?? ""}`);
    expect(new Set(srKeys).size).toBe(srKeys.length);
  });

  it("keeps anchors and a deterministic order", () => {
    const first = spoken("CMD");
    expect(first[0]?.anchor).toBe("combat-maneuver-defense");
    const again = spoken("CMD");
    expect(again.map((e) => `${e.id}/${e.anchor ?? ""}`)).toEqual(
      first.map((e) => `${e.id}/${e.anchor ?? ""}`),
    );
  });
});

const spellQuery = (query: string, patch: Partial<SpellFacets>): SearchFilter => ({
  ...spellsWith(patch),
  query,
});

describe("explainEmptyResults", () => {
  const opens = (filter: SearchFilter, entries: IndexEntry[] = CLASSED) =>
    searchIndex(entries, filter, 50);

  const promised = (
    action: { filter: SearchFilter; count?: number },
    entries: IndexEntry[] = CLASSED,
  ) => {
    const result = opens(action.filter, entries);
    if (action.count !== undefined) expect(result.total).toBe(action.count);
    return result.entries.map((entry) => entry.name);
  };

  it("names the level that hides a spell and clears only that level", () => {
    const empty = explainEmptyResults(CLASSED, spellQuery("haste", { level: 4 }), NAMES);
    expect(empty.kind).toBe("facets");
    expect(empty.message).toBe("No matches in Spells for “haste” at level 4.");
    const clear = empty.actions.find((action) => action.label === "Clear level 4");
    expect(clear).toBeDefined();
    expect(clear?.count).toBe(1);
    expect(clear?.filter.query).toBe("haste");
    expect(clear?.filter.facets.spells).toEqual(EMPTY_FACETS.spells);
    expect(promised(clear!)).toEqual(["Haste"]);
  });

  it("names a class and level together and keeps the other choice in each action", () => {
    const empty = explainEmptyResults(
      CLASSED,
      spellQuery("haste", { class: "wizard", level: 2 }),
      NAMES,
    );
    expect(empty.message).toBe("No matches in Spells for “haste” on the Wizard list at level 2.");
    const clearLevel = empty.actions.find((action) => action.label === "Clear level 2");
    const clearClass = empty.actions.find((action) => action.label === "Clear Wizard");
    expect(clearLevel?.filter.facets.spells).toEqual({ ...EMPTY_FACETS.spells, class: "wizard" });
    expect(clearClass?.filter.facets.spells).toEqual({ ...EMPTY_FACETS.spells, level: 2 });
    expect(promised(clearLevel!)).toEqual(["Haste"]);
    expect(promised(clearClass!)).toEqual(["Haste"]);
  });

  it("falls back to clearing every filter when no single facet is enough", () => {
    const empty = explainEmptyResults(
      CLASSED,
      spellQuery("haste", { class: "paladin", level: 9 }),
      NAMES,
    );
    expect(empty.actions.map((action) => action.label)).toEqual(["Clear filters"]);
    expect(empty.actions[0]?.count).toBe(1);
    expect(promised(empty.actions[0]!)).toEqual(["Haste"]);
  });

  it("points a spell scoped to the wrong collection at the collection that has it", () => {
    const empty = explainEmptyResults(
      SPOKEN,
      { ...EMPTY_FILTER, query: "magic missile", collection: "armors" },
      NAMES,
    );
    expect(empty.kind).toBe("collection");
    expect(empty.message).toBe("No matches in Armor for “magic missile”. It appears in Spells.");
    expect(empty.actions.map((action) => action.label)).toEqual(["Search Spells"]);
    expect(promised(empty.actions[0]!, SPOKEN)).toEqual(["Magic Missile"]);
  });

  it("offers the collections with matches plus all of them", () => {
    const empty = explainEmptyResults(
      ENTRIES,
      { ...EMPTY_FILTER, query: "fire", collection: "armors" },
      {},
    );
    expect(empty.actions.map((action) => action.label)).toEqual([
      "Search Spells",
      "Search Feats",
      "Search all collections",
    ]);
    expect(empty.actions.map((action) => action.count)).toEqual([4, 1, 5]);
    for (const action of empty.actions) promised(action, ENTRIES);
  });

  it("offers a unique near name for a miss and searches it", () => {
    const empty = explainEmptyResults(SPOKEN, { ...EMPTY_FILTER, query: "magic missel" }, NAMES);
    expect(empty.kind).toBe("miss");
    expect(empty.message).toBe("No matches anywhere for “magic missel”.");
    expect(empty.hint).toBeNull();
    expect(empty.suggestion?.name).toBe("Magic Missile");
    expect(empty.suggestion?.count).toBe(1);
    expect(promised(empty.suggestion!, SPOKEN)).toEqual(["Magic Missile"]);
  });

  it("gives a practical hint instead of inventing a correction for nonsense", () => {
    const empty = explainEmptyResults(SPOKEN, { ...EMPTY_FILTER, query: "asdfqwerzxcv" }, NAMES);
    expect(empty.kind).toBe("miss");
    expect(empty.message).toBe("No matches anywhere for “asdfqwerzxcv”.");
    expect(empty.actions).toEqual([]);
    expect(empty.suggestion).toBeNull();
    expect(empty.hint).toContain("shorter word");
  });

  it("explains empty filtered browsing and keeps the level when clearing the class", () => {
    const empty = explainEmptyResults(CLASSED, spellsWith({ class: "paladin", level: 3 }), NAMES);
    expect(empty.kind).toBe("facets");
    expect(empty.message).toBe("No spells on the Paladin list at level 3.");
    const clearClass = empty.actions.find((action) => action.label === "Clear Paladin");
    expect(clearClass?.filter.facets.spells).toEqual({ ...EMPTY_FACETS.spells, level: 3 });
    expect(promised(clearClass!)).toEqual(["Haste"]);
    expect(empty.actions.map((action) => action.label)).toEqual(["Clear Paladin", "Clear filters"]);
  });

  it("clears every filter for empty browsing no single facet can rescue", () => {
    const empty = explainEmptyResults(CLASSED, spellsWith({ class: "paladin", level: 9 }), NAMES);
    expect(empty.actions.map((action) => action.label)).toEqual(["Clear filters"]);
    expect(empty.actions[0]?.count).toBe(5);
    expect(promised(empty.actions[0]!)).toEqual([
      "Mage Hand",
      "Cure Light Wounds",
      "Mirror Image",
      "Haste",
      "Bolt of Glory",
    ]);
  });

  it("offers browsing when the chosen collection is empty", () => {
    const empty = explainEmptyResults(
      [feat("Toughness")],
      { ...EMPTY_FILTER, collection: "armors" },
      {},
    );
    expect(empty.kind).toBe("empty-collection");
    expect(empty.message).toBe("No pages in Armor.");
    expect(empty.actions.map((action) => action.label)).toEqual(["Browse all collections"]);
    expect(empty.actions[0]?.filter).toEqual(EMPTY_FILTER);
  });

  it("names a feat type in the same way", () => {
    const entries: IndexEntry[] = [{ ...feat("Power Attack"), facet: "Combat" }];
    const empty = explainEmptyResults(
      entries,
      {
        ...EMPTY_FILTER,
        query: "power",
        collection: "feats",
        facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, type: "Metamagic" } },
      },
      {},
    );
    expect(empty.message).toBe("No matches in Feats for “power” with the Metamagic type.");
    expect(empty.actions.map((action) => action.label)).toEqual(["Clear Metamagic"]);
    expect(promised(empty.actions[0]!, entries)).toEqual(["Power Attack"]);
  });
});

describe("explainEmptyResults near names", () => {
  it("recovers a missing space in a single-token spell name", () => {
    expect(searchIndex(SPOKEN, { ...EMPTY_FILTER, query: "magicmissile" }, 50).total).toBe(0);
    const empty = explainEmptyResults(SPOKEN, { ...EMPTY_FILTER, query: "magicmissile" }, NAMES);
    expect(empty.suggestion?.name).toBe("Magic Missile");
    expect(empty.suggestion?.count).toBe(1);
    expect(searchIndex(SPOKEN, empty.suggestion!.filter, 50).entries.map((e) => e.name)).toEqual([
      "Magic Missile",
    ]);
  });

  it("does not guess when two names are equally near", () => {
    const entries: IndexEntry[] = [spell("Foo Bar", 1), spell("Foo Baz", 1)];
    expect(searchIndex(entries, { ...EMPTY_FILTER, query: "foo bax" }, 50).total).toBe(0);
    const empty = explainEmptyResults(entries, { ...EMPTY_FILTER, query: "foo bax" }, NAMES);
    expect(empty.kind).toBe("miss");
    expect(empty.suggestion).toBeNull();
    expect(empty.hint).not.toBeNull();
  });
});

function monster(
  name: string,
  cr: string,
  facts: { creatureType?: string; size?: string; environment?: string } = {},
): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "monsters",
    facet: "",
    level: -1,
    monsterBits: monsterSearchBits({ cr, ...facts }),
  };
}

const MONSTERS: IndexEntry[] = [
  monster("Goblin", "1/3", {
    creatureType: "humanoid",
    size: "Small",
    environment: "temperate forests or plains",
  }),
  monster("Badger", "1/2", {
    creatureType: "animal",
    size: "Small",
    environment: "temperate forests",
  }),
  monster("Giant Ant", "2", { creatureType: "vermin", size: "Medium", environment: "any" }),
  monster("Draugr Captain", "3"),
  monster("Mummy", "5", { creatureType: "undead", size: "Medium", environment: "any" }),
  monster("Adlet", "10", {
    creatureType: "humanoid",
    size: "Medium",
    environment: "cold plains, hills, or mountains",
  }),
  monster("Baba Yaga", "30", { creatureType: "humanoid", size: "Medium" }),
  monster("Animated Bramble", "-"),
  feat("Power Attack"),
];

const monstersWith = (patch: Partial<MonsterFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "monsters",
  facets: { ...EMPTY_FACETS, monsters: { ...EMPTY_FACETS.monsters, ...patch } },
});

const monsterNames = (patch: Partial<MonsterFacets>): string[] =>
  searchIndex(MONSTERS, monstersWith(patch), 50).entries.map((e) => e.name);

describe("monster facets", () => {
  it("matches an exact CR, including a fraction below one", () => {
    expect(monsterNames({ crMin: "5", crMax: "5", type: "undead" })).toEqual(["Mummy"]);
    expect(monsterNames({ crMin: "1/3", crMax: "1/3" })).toEqual(["Goblin"]);
    expect(monsterNames({ crMin: "1/2", crMax: "1/2" })).toEqual(["Badger"]);
  });

  it("combines the name with the structured filters", () => {
    const undeadAtFive = {
      ...monstersWith({ crMin: "5", crMax: "5", type: "undead" }),
      query: "mummy",
    };
    expect(searchIndex(MONSTERS, undeadAtFive, 50).entries.map((e) => e.name)).toEqual(["Mummy"]);
    expect(searchIndex(MONSTERS, { ...undeadAtFive, query: "goblin" }, 50).total).toBe(0);
  });

  it("compares CR numerically rather than as text", () => {
    expect(monsterNames({ crMin: "2", crMax: "2" })).toEqual(["Giant Ant"]);
    expect(monsterNames({ crMin: "10", crMax: "10" })).toEqual(["Adlet"]);
    expect(monsterNames({ crMin: "2", crMax: "10" })).toEqual([
      "Giant Ant",
      "Draugr Captain",
      "Mummy",
      "Adlet",
    ]);
  });

  it("leaves either bound open", () => {
    expect(monsterNames({ crMin: "5" })).toEqual(["Mummy", "Adlet", "Baba Yaga"]);
    expect(monsterNames({ crMax: "1/2" })).toEqual(["Goblin", "Badger"]);
  });

  it("matches compound environments on every terrain they name", () => {
    expect(monsterNames({ environment: "forest" })).toEqual(["Goblin", "Badger"]);
    expect(monsterNames({ environment: "plains" })).toEqual(["Goblin", "Adlet"]);
    expect(monsterNames({ environment: "mountains" })).toEqual(["Adlet"]);
  });

  it("keeps any distinct from a missing environment", () => {
    expect(monsterNames({ environment: "any" })).toEqual(["Giant Ant", "Mummy"]);
    expect(monsterNames({ environment: "forest" })).not.toContain("Baba Yaga");
    expect(monsterNames({ environment: "forest" })).not.toContain("Draugr Captain");
  });

  it("never matches a specific filter on a field the statblock leaves blank", () => {
    expect(monsterNames({ type: "undead" })).toEqual(["Mummy"]);
    expect(monsterNames({ size: "Medium" })).not.toContain("Draugr Captain");
    expect(monsterNames({ crMin: "3", crMax: "3" })).toEqual(["Draugr Captain"]);
  });

  it("sorts by CR, with an unrecorded CR last", () => {
    expect(monsterNames({})).toEqual([
      "Goblin",
      "Badger",
      "Giant Ant",
      "Draugr Captain",
      "Mummy",
      "Adlet",
      "Baba Yaga",
      "Animated Bramble",
    ]);
  });

  it("ignores monster facets while another collection is selected", () => {
    expect(
      searchIndex(
        MONSTERS,
        { ...monstersWith({ type: "undead" }), collection: "feats" },
        50,
      ).entries.map((e) => e.name),
    ).toEqual(["Power Attack"]);
  });

  it("clears monster facets on leaving Monsters and keeps them while staying", () => {
    const selection = {
      crMin: "1/3",
      crMax: "10",
      type: "undead",
      size: "Medium",
      environment: "forest",
    } as const;
    const state = monstersWith(selection).facets;
    expect(keepFacets(state, "monsters").monsters).toEqual(selection);
    expect(keepFacets(keepFacets(state, "feats"), "monsters").monsters).toEqual(
      EMPTY_FACETS.monsters,
    );
    expect(keepFacets(state, null).monsters).toEqual(EMPTY_FACETS.monsters);
  });

  it("says which bound is wrong when the minimum is above the maximum", () => {
    const filter = monstersWith({ crMin: "6", crMax: "3", type: "undead" });
    expect(searchIndex(MONSTERS, filter, 50).total).toBe(0);
    const empty = explainEmptyResults(MONSTERS, filter, NAMES);
    expect(empty.kind).toBe("facets");
    expect(empty.message).toContain("minimum challenge rating is above the maximum");
    const clear = empty.actions.find((action) => action.label === "Clear challenge rating");
    expect(clear?.filter.facets.monsters).toEqual({
      ...filter.facets.monsters,
      crMin: null,
      crMax: null,
    });
    expect(searchIndex(MONSTERS, clear!.filter, 50).entries.map((e) => e.name)).toEqual(["Mummy"]);
  });
});

describe("monster filter URLs", () => {
  const monsterFilter: SearchFilter = {
    query: "undead",
    collection: "monsters",
    facets: {
      ...EMPTY_FACETS,
      monsters: {
        crMin: "1/3",
        crMax: "10",
        type: "undead",
        size: "Medium",
        environment: "forest",
      },
    },
  };

  it("round-trips every monster facet", () => {
    const href = searchHref(monsterFilter);
    expect(parseSearchQuery(href.replace(/^#\/\?/, ""))).toEqual(monsterFilter);
  });

  it("writes parameters in a fixed order", () => {
    expect(searchHref(monsterFilter)).toBe(
      "#/?q=undead&c=monsters&crmin=1%2F3&crmax=10&type=undead&size=Medium&environment=forest",
    );
  });

  it("drops invalid bounds and unknown facet values", () => {
    const parsed = parseSearchQuery(
      "c=monsters&crmin=abc&crmax=1%2F0&type=dragon&size=Huge&environment=space",
    );
    expect(parsed.facets.monsters).toEqual({
      crMin: null,
      crMax: null,
      type: "dragon",
      size: "Huge",
      environment: null,
    });
  });

  it("reads a hand-typed CR as its printed value and a size in any case", () => {
    const parsed = parseSearchQuery("c=monsters&crmin=0.5&crmax=1%2F16&size=large");
    expect(parsed.facets.monsters).toMatchObject({ crMin: "1/2", crMax: null, size: "Large" });
  });
});

function itemRow(name: string, patch: Parameters<typeof itemSearchBits>[0]): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "items",
    facet: "",
    level: -1,
    itemBits: itemSearchBits(patch),
  };
}

function weaponRow(name: string, patch: Parameters<typeof weaponSearchBits>[0]): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "weapons",
    facet: "",
    level: -1,
    weaponBits: weaponSearchBits(patch),
  };
}

function armorRow(name: string, patch: Parameters<typeof armorSearchBits>[0]): IndexEntry {
  return {
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    collection: "armors",
    facet: "",
    level: -1,
    armorBits: armorSearchBits(patch),
  };
}

const ITEMS: IndexEntry[] = [
  itemRow("Ring of Protection +1", {
    price: 2000,
    slot: "ring",
    subType: "wondrous",
    cl: 6,
  }),
  itemRow("Ring of Sustenance", {
    price: 2500,
    slot: "ring",
    subType: "wondrous",
    aura: { school: "con" },
  }),
  itemRow("Ring of Protection +2", {
    price: 8000,
    slot: "ring",
    subType: "wondrous",
    cl: 6,
  }),
  itemRow("Ring of Regeneration", {
    price: 90000,
    slot: "ring",
    subType: "wondrous",
    cl: 11,
  }),
  // Magic by subtype despite the vendored copy recording no aura or caster level.
  itemRow("Antennae", { price: 70000, slot: "eyes", subType: "wondrous" }),
  itemRow("Spirit Revivification Incense", {
    price: 800,
    slot: "slotless",
    subType: "wondrous",
    aura: { school: "con" },
  }),
  itemRow("Rope, hempen (50 ft.)", { price: 1, subType: "adventuring" }),
  itemRow("Ball (2 in)", { price: 0.08, subType: "gear" }),
  itemRow("Kit, Psychic's", { price: 0, subType: undefined }),
  // No price recorded: never free, and never matched by a bound.
  itemRow("Apollyon Ring", { slot: "ring", subType: "wondrous", cl: 10 }),
  itemRow("Fuse grenade", { price: 100, subType: "gear" }),
];

const WEAPONS: IndexEntry[] = [
  weaponRow("Longsword", { price: 15, proficiency: "martial", category: "melee" }),
  weaponRow("Quarterstaff", { price: 0, proficiency: "simple", category: "melee" }),
  weaponRow("Longbow", { price: 75, proficiency: "martial", category: "ranged" }),
  weaponRow("Light Crossbow", { price: 35, proficiency: "simple", category: "ranged" }),
  weaponRow("Khopesh", { price: 20, proficiency: "exotic", category: "melee" }),
  weaponRow("Dagger", { price: 2, proficiency: "simple", category: "melee" }),
  weaponRow("Shuriken", { price: 0.2, proficiency: "exotic", category: "ranged" }),
];

const ARMORS: IndexEntry[] = [
  armorRow("Chain Shirt", { price: 100, slot: "armor", proficiency: "lightArmor" }),
  armorRow("Full Plate", { price: 1500, slot: "armor", proficiency: "heavyArmor" }),
  armorRow("Buckler", { price: 5, slot: "shield", proficiency: "other" }),
  armorRow("Tower Shield", { price: 30, slot: "shield", proficiency: "towerShield" }),
  armorRow("Light Steel Shield", { price: 9, slot: "shield", proficiency: "lightShield" }),
];

const itemsWith = (patch: Partial<ItemFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "items",
  facets: { ...EMPTY_FACETS, items: { ...EMPTY_FACETS.items, ...patch } },
});

const weaponsWith = (patch: Partial<WeaponFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "weapons",
  facets: { ...EMPTY_FACETS, weapons: { ...EMPTY_FACETS.weapons, ...patch } },
});

const armorsWith = (patch: Partial<ArmorFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "armors",
  facets: { ...EMPTY_FACETS, armors: { ...EMPTY_FACETS.armors, ...patch } },
});

const itemNames = (patch: Partial<ItemFacets>): string[] =>
  searchIndex(ITEMS, itemsWith(patch), 50).entries.map((entry) => entry.name);

const weaponNames = (patch: Partial<WeaponFacets>): string[] =>
  searchIndex(WEAPONS, weaponsWith(patch), 50).entries.map((entry) => entry.name);

const armorNames = (patch: Partial<ArmorFacets>): string[] =>
  searchIndex(ARMORS, armorsWith(patch), 50).entries.map((entry) => entry.name);

describe("item facets", () => {
  it("matches an inclusive price ceiling and floor", () => {
    const cheap = itemNames({ max: 5000 });
    expect(cheap).toEqual(
      expect.arrayContaining([
        "Ring of Protection +1",
        "Ring of Sustenance",
        "Spirit Revivification Incense",
        "Rope, hempen (50 ft.)",
        "Ball (2 in)",
        "Kit, Psychic's",
        "Fuse grenade",
      ]),
    );
    expect(cheap).not.toContain("Ring of Protection +2");
    expect(cheap).not.toContain("Antennae");
    expect(cheap).not.toContain("Apollyon Ring");
    expect(itemNames({ min: 5000 })).toEqual([
      "Antennae",
      "Ring of Protection +2",
      "Ring of Regeneration",
    ]);
  });

  it("includes an item priced exactly on the bound", () => {
    expect(itemNames({ max: 100 })).toContain("Fuse grenade");
    expect(itemNames({ max: 50 })).not.toContain("Fuse grenade");
    expect(itemNames({ min: 2500 })).toContain("Ring of Sustenance");
    expect(itemNames({ min: 5000 })).not.toContain("Ring of Sustenance");
  });

  it("keeps a zero price distinct from a missing one", () => {
    expect(itemNames({ max: 0 })).toEqual(["Kit, Psychic's"]);
    expect(itemNames({ min: 0, max: 0 })).toEqual(["Kit, Psychic's"]);
    expect(itemNames({ min: 0 })).not.toContain("Apollyon Ring");
  });

  it("compares fractional prices exactly", () => {
    expect(itemNames({ max: 1 })).toEqual(
      expect.arrayContaining(["Ball (2 in)", "Rope, hempen (50 ft.)", "Kit, Psychic's"]),
    );
    expect(itemNames({ max: 0 })).not.toContain("Ball (2 in)");
    expect(itemNames({ min: 1 })).not.toContain("Ball (2 in)");
    expect(itemNames({ min: 1 })).toContain("Rope, hempen (50 ft.)");
  });

  it("combines magic status, slot and price", () => {
    expect(itemNames({ magic: "magic", slot: "ring", max: 5000 })).toEqual([
      "Ring of Protection +1",
      "Ring of Sustenance",
    ]);
  });

  it("matches an explicitly slotless item but not one with no slot", () => {
    expect(itemNames({ slot: "slotless" })).toEqual(["Spirit Revivification Incense"]);
    const rings = itemNames({ slot: "ring" });
    expect(rings).toContain("Ring of Protection +1");
    expect(rings).not.toContain("Rope, hempen (50 ft.)");
    expect(rings).not.toContain("Kit, Psychic's");
  });

  it("separates mundane gear from magic, including a magic item with no aura", () => {
    expect(itemNames({ magic: "mundane" })).toEqual([
      "Ball (2 in)",
      "Fuse grenade",
      "Kit, Psychic's",
      "Rope, hempen (50 ft.)",
    ]);
    expect(itemNames({ magic: "magic" })).toContain("Antennae");
  });

  it("applies a name and the facets together", () => {
    expect(itemNames({ max: 5000 }).includes("Ring of Protection +2")).toBe(false);
    const found = searchIndex(ITEMS, { ...itemsWith({ max: 5000 }), query: "ring" }, 50).entries;
    expect(found.map((entry) => entry.name)).toEqual([
      "Ring of Protection +1",
      "Ring of Sustenance",
    ]);
    expect(searchIndex(ITEMS, { ...itemsWith({ max: 5000 }), query: "antennae" }, 50).total).toBe(
      0,
    );
  });
});

describe("weapon facets", () => {
  it("separates simple, martial and exotic proficiency", () => {
    expect(weaponNames({ proficiency: "simple" })).toEqual([
      "Dagger",
      "Light Crossbow",
      "Quarterstaff",
    ]);
    expect(weaponNames({ proficiency: "martial" })).toEqual(["Longbow", "Longsword"]);
    expect(weaponNames({ proficiency: "exotic" })).toEqual(["Khopesh", "Shuriken"]);
  });

  it("separates melee from ranged", () => {
    expect(weaponNames({ category: "melee" })).toEqual([
      "Dagger",
      "Khopesh",
      "Longsword",
      "Quarterstaff",
    ]);
    expect(weaponNames({ category: "ranged" })).toEqual(["Light Crossbow", "Longbow", "Shuriken"]);
  });

  it("finds martial melee equipment within budget", () => {
    expect(weaponNames({ proficiency: "martial", category: "melee", max: 50 })).toEqual([
      "Longsword",
    ]);
    expect(weaponNames({ proficiency: "martial", category: "melee", max: 10 })).toEqual([]);
  });

  it("handles a free weapon and a fractional one", () => {
    expect(weaponNames({ max: 0 })).toEqual(["Quarterstaff"]);
    expect(weaponNames({ max: 1 })).toEqual(["Quarterstaff", "Shuriken"]);
    expect(weaponNames({ min: 1 })).not.toContain("Shuriken");
  });

  it("keeps the weapon facets out of another collection", () => {
    expect(
      searchIndex(ITEMS, { ...weaponsWith({ proficiency: "martial" }), collection: "items" }, 50)
        .total,
    ).toBe(ITEMS.length);
  });
});

describe("armor facets", () => {
  it("separates shields from body armor", () => {
    expect(armorNames({ slot: "shield" })).toEqual([
      "Buckler",
      "Light Steel Shield",
      "Tower Shield",
    ]);
    expect(armorNames({ slot: "armor" })).toEqual(["Chain Shirt", "Full Plate"]);
  });

  it("matches the armor groupings by proficiency", () => {
    expect(armorNames({ proficiency: "lightArmor" })).toEqual(["Chain Shirt"]);
    expect(armorNames({ proficiency: "heavyArmor" })).toEqual(["Full Plate"]);
    expect(armorNames({ proficiency: "towerShield" })).toEqual(["Tower Shield"]);
  });

  it("combines kind, proficiency and a price ceiling", () => {
    expect(armorNames({ slot: "shield", proficiency: "towerShield", max: 30 })).toEqual([
      "Tower Shield",
    ]);
    expect(armorNames({ slot: "shield", proficiency: "towerShield", max: 10 })).toEqual([]);
    expect(armorNames({ slot: "shield", max: 10 })).toEqual(["Buckler", "Light Steel Shield"]);
  });
});

describe("equipment facet resets", () => {
  it("clears equipment facets on leaving the collection and keeps them while staying", () => {
    const items = { min: 0, max: 5000, slot: "ring", magic: "magic" } as const;
    const weapons = { min: 0, max: 50, proficiency: "martial", category: "melee" } as const;
    const armors = { min: 0, max: 30, slot: "shield", proficiency: "towerShield" } as const;
    const state = { ...EMPTY_FACETS, items, weapons, armors };
    expect(keepFacets(state, "items")).toEqual({
      ...EMPTY_FACETS,
      items,
    });
    expect(keepFacets(state, "weapons")).toEqual({
      ...EMPTY_FACETS,
      weapons,
    });
    expect(keepFacets(state, "armors")).toEqual({
      ...EMPTY_FACETS,
      armors,
    });
    expect(keepFacets(keepFacets(state, "items"), "feats").items).toEqual(EMPTY_FACETS.items);
  });
});

describe("equipment price problems", () => {
  it("says the bounds cannot overlap and clears only the price", () => {
    const filter = itemsWith({ min: 5000, max: 100, magic: "magic" });
    expect(searchIndex(ITEMS, filter, 50).total).toBe(0);
    const empty = explainEmptyResults(ITEMS, filter, NAMES);
    expect(empty.kind).toBe("facets");
    expect(empty.message).toContain("minimum price is above the maximum");
    const clear = empty.actions.find((action) => action.label === "Clear price");
    expect(clear?.filter.facets.items).toEqual({ ...filter.facets.items, min: null, max: null });
    expect(searchIndex(ITEMS, clear!.filter, 50).total).toBeGreaterThan(0);
  });

  it("does the same for weapons and armor", () => {
    for (const [entries, filter] of [
      [WEAPONS, weaponsWith({ min: 75, max: 15 })],
      [ARMORS, armorsWith({ min: 100, max: 5 })],
    ] as const) {
      const empty = explainEmptyResults(entries, filter, NAMES);
      expect(empty.message).toContain("minimum price is above the maximum");
      const clear = empty.actions.find((action) => action.label === "Clear price");
      if (
        filter.collection !== "items" &&
        filter.collection !== "weapons" &&
        filter.collection !== "armors"
      ) {
        throw new Error("expected an equipment collection");
      }
      expect(clear?.filter.facets[filter.collection]).toMatchObject({ min: null, max: null });
    }
  });

  it("names the active constraints when a filter hides every row", () => {
    expect(
      explainEmptyResults(ITEMS, itemsWith({ magic: "magic", slot: "ring", max: 100 }), NAMES)
        .message,
    ).toBe("No items that are magical, in the ring slot, costing up to 100 gp.");
    expect(
      explainEmptyResults(
        WEAPONS,
        weaponsWith({ proficiency: "martial", category: "melee", max: 10 }),
        NAMES,
      ).message,
    ).toBe("No weapons that are martial melee, costing up to 10 gp.");
    expect(
      explainEmptyResults(
        ARMORS,
        armorsWith({ slot: "shield", proficiency: "towerShield", max: 10 }),
        NAMES,
      ).message,
    ).toBe("No armor of the shield type, with tower shield proficiency, costing up to 10 gp.");
  });
});

describe("equipment filter URLs", () => {
  it("round-trips every equipment facet in a fixed order", () => {
    const itemFilter: SearchFilter = {
      query: "ring",
      collection: "items",
      facets: {
        ...EMPTY_FACETS,
        items: { min: 0, max: 5000, slot: "ring", magic: "magic" },
      },
    };
    const itemHref = searchHref(itemFilter);
    expect(itemHref).toBe("#/?q=ring&c=items&pmin=0&pmax=5000&slot=ring&magic=magic");
    expect(parseSearchQuery(itemHref.replace(/^#\/\?/, ""))).toEqual(itemFilter);

    const weaponFilter: SearchFilter = {
      query: "",
      collection: "weapons",
      facets: {
        ...EMPTY_FACETS,
        weapons: { min: 0, max: 50, proficiency: "martial", category: "melee" },
      },
    };
    const weaponHref = searchHref(weaponFilter);
    expect(weaponHref).toBe("#/?c=weapons&pmin=0&pmax=50&prof=martial&cat=melee");
    expect(parseSearchQuery(weaponHref.replace(/^#\/\?/, ""))).toEqual(weaponFilter);

    const armorFilter: SearchFilter = {
      query: "",
      collection: "armors",
      facets: {
        ...EMPTY_FACETS,
        armors: { min: 5, max: 1000, slot: "shield", proficiency: "towerShield" },
      },
    };
    const armorHref = searchHref(armorFilter);
    expect(armorHref).toBe("#/?c=armors&pmin=5&pmax=1000&kind=shield&prof=towerShield");
    expect(parseSearchQuery(armorHref.replace(/^#\/\?/, ""))).toEqual(armorFilter);
  });

  it("drops off-scale, negative, fractional and unknown values", () => {
    expect(
      parseSearchQuery("c=items&pmin=abc&pmax=0.5&slot=toString&magic=yes").facets.items,
    ).toEqual(EMPTY_FACETS.items);
    expect(parseSearchQuery("c=items&pmin=-1&pmax=1000000").facets.items).toEqual(
      EMPTY_FACETS.items,
    );
    expect(parseSearchQuery("c=weapons&pmin=1e3&prof=nope&cat=thrown").facets.weapons).toEqual(
      EMPTY_FACETS.weapons,
    );
    expect(parseSearchQuery("c=armors&kind=nope&prof=shield").facets.armors).toEqual(
      EMPTY_FACETS.armors,
    );
  });

  it("reads the offered breakpoints and known values", () => {
    expect(
      parseSearchQuery("c=weapons&pmin=5&pmax=250&prof=simple&cat=ranged").facets.weapons,
    ).toEqual({ min: 5, max: 250, proficiency: "simple", category: "ranged" });
    expect(parseSearchQuery("c=items&slot=slotless&magic=mundane").facets.items).toEqual({
      ...EMPTY_FACETS.items,
      slot: "slotless",
      magic: "mundane",
    });
  });
});

function featWith(name: string, facts: IndexEntry["featPrereqs"], facet = "Combat"): IndexEntry {
  return {
    ...feat(name),
    facet,
    ...(facts === undefined ? {} : { featPrereqs: facts }),
  };
}

const FEAT_ROWS: IndexEntry[] = [
  featWith("Power Attack", {
    required: [],
    anyOf: [],
    bab: 1,
    abilities: [{ ability: "str", min: 13 }],
  }),
  featWith("Cleave", {
    required: ["power-attack"],
    anyOf: [],
    bab: 1,
    abilities: [{ ability: "str", min: 13 }],
  }),
  featWith("Great Cleave", {
    required: ["power-attack", "cleave"],
    anyOf: [],
    bab: 4,
    abilities: [{ ability: "str", min: 13 }],
  }),
  featWith("Improvised Weapon Mastery", {
    required: [],
    anyOf: [["catch-off-guard", "throw-anything"]],
    bab: 8,
    abilities: [],
  }),
  featWith("Catch Off-Guard", undefined),
  featWith("Throw Anything", undefined),
  featWith("Weapon Finesse", { required: [], anyOf: [], abilities: [{ ability: "dex", min: 13 }] }),
  featWith("Two-Weapon Fighting", {
    required: [],
    anyOf: [],
    abilities: [{ ability: "dex", min: 15 }],
  }),
  featWith("Dodge", { required: [], anyOf: [], abilities: [{ ability: "dex", min: 13 }] }),
  featWith("Mobility", {
    required: ["dodge"],
    anyOf: [],
    abilities: [{ ability: "dex", min: 13 }],
  }),
  featWith("Combat Expertise", {
    required: [],
    anyOf: [],
    abilities: [{ ability: "int", min: 13 }],
  }),
  featWith("Spring Attack", {
    required: ["dodge", "mobility"],
    anyOf: [],
    bab: 4,
    abilities: [{ ability: "dex", min: 13 }],
  }),
  featWith("Whirlwind Attack", {
    required: ["combat-expertise", "dodge", "mobility", "spring-attack"],
    anyOf: [],
    bab: 4,
    abilities: [
      { ability: "dex", min: 13 },
      { ability: "int", min: 13 },
    ],
  }),
  featWith("BAB Zero", { required: [], anyOf: [], bab: 0, abilities: [] }, "General"),
  featWith("Toughness", undefined, "General"),
  featWith("Aberrant Tumor", undefined, "General"),
];

const featsWith = (patch: Partial<FeatFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "feats",
  facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, ...patch } },
});

const featNames = (patch: Partial<FeatFacets>): string[] =>
  searchIndex(FEAT_ROWS, featsWith(patch), 50).entries.map((entry) => entry.name);

const FEAT_NAMES = new Map(FEAT_ROWS.map((entry) => [entry.id, entry.name]));

describe("feat requirement facets", () => {
  it("filters by a direct prerequisite feat, including alternatives", () => {
    expect(featNames({ prereq: "power-attack" })).toEqual(["Cleave", "Great Cleave"]);
    expect(featNames({ prereq: "catch-off-guard" })).toEqual(["Improvised Weapon Mastery"]);
    expect(featNames({ prereq: "throw-anything" })).toEqual(["Improvised Weapon Mastery"]);
    expect(featNames({ prereq: "dodge" })).toEqual([
      "Mobility",
      "Spring Attack",
      "Whirlwind Attack",
    ]);
    expect(featNames({ prereq: "missing-feat" })).toEqual([]);
  });

  it("keeps the prerequisite composable with type and text", () => {
    const found = searchIndex(
      FEAT_ROWS,
      { ...featsWith({ prereq: "power-attack", type: "Combat" }), query: "cleave" },
      50,
    ).entries;
    expect(found.map((entry) => entry.name)).toEqual(["Cleave", "Great Cleave"]);
    expect(
      searchIndex(FEAT_ROWS, featsWith({ prereq: "power-attack", type: "General" }), 50).total,
    ).toBe(0);
  });

  it("matches a recorded BAB minimum at or below the cutoff", () => {
    expect(featNames({ bab: 0 })).toEqual(["BAB Zero"]);
    expect(featNames({ bab: 1 })).toEqual(["BAB Zero", "Cleave", "Power Attack"]);
    expect(featNames({ bab: 4 })).toEqual([
      "BAB Zero",
      "Cleave",
      "Great Cleave",
      "Power Attack",
      "Spring Attack",
      "Whirlwind Attack",
    ]);
    expect(featNames({ bab: 100 })).not.toContain("Toughness");
    expect(featNames({ bab: 100 })).not.toContain("Aberrant Tumor");
  });

  it("matches a specific ability requirement and its threshold", () => {
    expect(featNames({ ability: "str", abilityMax: 13 })).toEqual([
      "Cleave",
      "Great Cleave",
      "Power Attack",
    ]);
    expect(featNames({ ability: "str", abilityMax: 12 })).toEqual([]);
    expect(featNames({ ability: "str" })).toEqual(["Cleave", "Great Cleave", "Power Attack"]);
    expect(featNames({ ability: "dex", abilityMax: 13 })).toEqual([
      "Dodge",
      "Mobility",
      "Spring Attack",
      "Weapon Finesse",
      "Whirlwind Attack",
    ]);
    expect(featNames({ ability: "dex", abilityMax: 14 })).not.toContain("Two-Weapon Fighting");
    expect(featNames({ ability: "dex", abilityMax: 15 })).toContain("Two-Weapon Fighting");
    expect(featNames({ ability: "int", abilityMax: 13 })).toEqual([
      "Combat Expertise",
      "Whirlwind Attack",
    ]);
    expect(featNames({ ability: "str", abilityMax: 100 })).not.toContain("Toughness");
  });

  it("names the matching requirement on a row", () => {
    const cleave = FEAT_ROWS.find((entry) => entry.id === "cleave")!;
    expect(
      featRowFacts(cleave, { ...EMPTY_FACETS.feats, prereq: "power-attack" }, FEAT_NAMES),
    ).toEqual(["needs Power Attack"]);
    const improvised = FEAT_ROWS.find((entry) => entry.id === "improvised-weapon-mastery")!;
    expect(
      featRowFacts(improvised, { ...EMPTY_FACETS.feats, prereq: "catch-off-guard" }, FEAT_NAMES),
    ).toEqual(["needs one of Catch Off-Guard, Throw Anything"]);
    const great = FEAT_ROWS.find((entry) => entry.id === "great-cleave")!;
    expect(
      featRowFacts(
        great,
        { ...EMPTY_FACETS.feats, bab: 4, ability: "str", abilityMax: 13 },
        FEAT_NAMES,
      ),
    ).toEqual(["BAB +4", "Strength 13"]);
    expect(featRowFacts(cleave, EMPTY_FACETS.feats, FEAT_NAMES)).toEqual([]);
  });

  it("offers only the feats that are someone's prerequisite", () => {
    expect(featPrereqChoices(FEAT_ROWS).map((choice) => choice.id)).toEqual([
      "catch-off-guard",
      "cleave",
      "combat-expertise",
      "dodge",
      "mobility",
      "power-attack",
      "spring-attack",
      "throw-anything",
    ]);
    expect(featBabChoices(FEAT_ROWS)).toEqual([0, 1, 4, 8]);
    expect(featAbilityChoices(FEAT_ROWS)).toEqual(["str", "dex", "int"]);
    expect(featAbilityMinChoices(FEAT_ROWS, "dex")).toEqual([13, 15]);
    expect(featAbilityMinChoices(FEAT_ROWS, null)).toEqual([13, 15]);
  });

  it("explains which requirement emptied the results and clears only it", () => {
    const empty = explainEmptyResults(FEAT_ROWS, featsWith({ prereq: "power-attack", bab: 0 }), {});
    expect(empty.message).toContain("that require Power Attack");
    expect(empty.message).toContain("base attack minimum of at most +0");
    const clearBab = empty.actions.find((action) => action.label === "Clear BAB +0");
    expect(clearBab).toBeDefined();
    expect(clearBab?.filter.facets.feats).toEqual({
      ...EMPTY_FACETS.feats,
      prereq: "power-attack",
    });
    expect(searchIndex(FEAT_ROWS, clearBab!.filter, 50).entries.map((entry) => entry.name)).toEqual(
      ["Cleave", "Great Cleave"],
    );
  });

  it("round-trips every feat facet in a fixed order", () => {
    const filter: SearchFilter = {
      query: "cleave",
      collection: "feats",
      facets: {
        ...EMPTY_FACETS,
        feats: { type: "Combat", prereq: "power-attack", bab: 4, ability: "str", abilityMax: 13 },
      },
    };
    const href = searchHref(filter);
    expect(href).toBe("#/?q=cleave&c=feats&type=Combat&preq=power-attack&bab=4&abil=str&amin=13");
    expect(parseSearchQuery(href.replace(/^#\/\?/, ""))).toEqual(filter);
  });

  it("drops a malformed prerequisite, BAB or ability from the URL", () => {
    expect(parseSearchQuery("c=feats&preq=Bad_ID&bab=-1&abil=nope&amin=13").facets.feats).toEqual(
      EMPTY_FACETS.feats,
    );
    expect(parseSearchQuery("c=feats&abil=str&amin=abc").facets.feats).toMatchObject({
      ability: "str",
      abilityMax: null,
    });
    expect(parseSearchQuery("c=feats&amin=13").facets.feats.abilityMax).toBeNull();
  });

  it("clears feat facets on leaving Feats and keeps them while staying", () => {
    const selection = {
      type: "Combat",
      prereq: "power-attack",
      bab: 4,
      ability: "str",
      abilityMax: 13,
    } as const;
    const state = featsWith(selection).facets;
    expect(keepFacets(state, "feats").feats).toEqual(selection);
    expect(keepFacets(keepFacets(state, "spells"), "feats").feats).toEqual(EMPTY_FACETS.feats);
    expect(keepFacets(state, null).feats).toEqual(EMPTY_FACETS.feats);
  });
});

const OPTION_NAMES: Record<string, string> = {
  sorcerer: "Sorcerer",
  cleric: "Cleric",
  cavalier: "Cavalier",
  samurai: "Samurai",
  witch: "Witch",
  barbarian: "Barbarian",
  barbarianUnchained: "Barbarian (Unchained)",
  skald: "Skald",
};

const OPTION_ROWS: IndexEntry[] = [
  {
    id: "aberrant",
    name: "Aberrant",
    collection: "class-options",
    facet: "Sorcerer bloodline",
    level: -1,
    optionClasses: ["sorcerer"],
    optionLevel: 1,
  },
  {
    id: "aberrant",
    name: "Acidic Ray (Sp)",
    collection: "class-options",
    facet: "Sorcerer bloodline: Aberrant · 1st level",
    level: -1,
    anchor: "acidic-ray",
    optionClasses: ["sorcerer"],
    optionLevel: 1,
  },
  {
    id: "cloud-subdomain",
    name: "Cloud",
    collection: "class-options",
    facet: "Cleric subdomain · Air Domain",
    level: -1,
    optionClasses: ["cleric"],
    optionLevel: 1,
  },
  {
    id: "cloud-subdomain",
    name: "Thundercloud",
    collection: "class-options",
    facet: "Cleric subdomain: Cloud · 8th level",
    level: -1,
    anchor: "thundercloud",
    optionClasses: ["cleric"],
    optionLevel: 8,
  },
  {
    id: "order-of-the-blossom",
    name: "Order of the Blossom",
    collection: "class-options",
    facet: "Cavalier order",
    level: -1,
    optionClasses: ["cavalier", "samurai"],
    optionLevel: 2,
  },
  {
    id: "cackle",
    name: "Cackle",
    collection: "class-options",
    facet: "Witch hex",
    level: -1,
    optionClasses: ["witch"],
  },
  {
    id: "air-domain",
    name: "Air",
    collection: "class-options",
    facet: "Cleric domain",
    level: -1,
    optionClasses: ["cleric"],
    optionLevel: 1,
  },
  {
    id: "abyssal-blood",
    name: "Abyssal Blood",
    collection: "class-options",
    facet: "Rage power",
    level: -1,
    optionClasses: ["barbarian", "barbarianUnchained", "skald"],
    optionLevel: 2,
  },
];

const optionsWith = (patch: Partial<ClassOptionFacets>): SearchFilter => ({
  ...EMPTY_FILTER,
  collection: "class-options",
  facets: {
    ...EMPTY_FACETS,
    "class-options": { ...EMPTY_FACETS["class-options"], ...patch },
  },
});

const optionNames = (patch: Partial<ClassOptionFacets>): string[] =>
  searchIndex(OPTION_ROWS, optionsWith(patch), 50).entries.map((entry) => entry.name);

describe("class-option class and level facets", () => {
  it("finds an option from each class that can choose it", () => {
    expect(optionNames({ classTag: "sorcerer" })).toEqual(["Aberrant", "Acidic Ray (Sp)"]);
    expect(optionNames({ classTag: "cavalier" })).toEqual(["Order of the Blossom"]);
    expect(optionNames({ classTag: "samurai" })).toEqual(["Order of the Blossom"]);
    expect(optionNames({ classTag: "skald" })).toEqual(["Abyssal Blood"]);
    expect(optionNames({ classTag: "wizard" })).toEqual([]);
  });

  it("ignores recorded levels for ordering unless a level cutoff is active", () => {
    const unlevelled = OPTION_ROWS.map(({ optionLevel: _level, ...row }) => row);
    expect(optionNames({})).toEqual(
      searchIndex(unlevelled, optionsWith({}), 50).entries.map((entry) => entry.name),
    );
  });

  it("filters on the lowest recorded level, keeping a later power out", () => {
    expect(optionNames({ level: 1 })).toEqual(["Aberrant", "Air", "Cloud", "Acidic Ray (Sp)"]);
    expect(optionNames({ level: 1 })).not.toContain("Thundercloud");
    expect(optionNames({ level: 8 })).toEqual([
      "Aberrant",
      "Air",
      "Cloud",
      "Abyssal Blood",
      "Order of the Blossom",
      "Acidic Ray (Sp)",
      "Thundercloud",
    ]);
  });

  it("leaves an entry with no recorded level out of a level filter", () => {
    expect(optionNames({ level: 20 })).not.toContain("Cackle");
    expect(optionNames({ classTag: "witch" })).toEqual(["Cackle"]);
  });

  it("combines kind, class and level", () => {
    expect(optionNames({ kind: "Cleric subdomain", classTag: "cleric", level: 1 })).toEqual([
      "Cloud",
    ]);
    expect(optionNames({ kind: "Cleric subdomain", classTag: "cleric", level: 8 })).toEqual([
      "Cloud",
      "Thundercloud",
    ]);
    expect(optionNames({ kind: "Cleric domain", classTag: "cleric", level: 1 })).toEqual(["Air"]);
  });

  it("counts kinds under the chosen class and level without dropping the kind list", () => {
    const counts = optionKindCounts(OPTION_ROWS, { classTag: "cleric", level: 1 });
    expect(counts.find((kind) => kind.label === "Cleric subdomain")).toEqual({
      label: "Cleric subdomain",
      plural: "Cleric subdomains",
      count: 1,
    });
    expect(counts.find((kind) => kind.label === "Witch hex")?.count).toBe(0);
    expect(counts.map((kind) => kind.label)).toContain("Witch hex");
  });

  it("offers only classes owning the chosen kind, with their page counts", () => {
    expect(optionClassChoices(OPTION_ROWS, "Cavalier order", OPTION_NAMES)).toEqual([
      { tag: "cavalier", name: "Cavalier", count: 1 },
      { tag: "samurai", name: "Samurai", count: 1 },
    ]);
    expect(optionClassChoices(OPTION_ROWS, "Cleric subdomain", OPTION_NAMES)).toEqual([
      { tag: "cleric", name: "Cleric", count: 1 },
    ]);
    expect(optionLevelChoices(OPTION_ROWS)).toEqual([1, 2, 8]);
  });

  it("names the owning class and recorded level on a row", () => {
    const order = OPTION_ROWS.find((entry) => entry.id === "order-of-the-blossom")!;
    expect(
      optionRowFacts(order, { kind: null, classTag: "samurai", level: null }, OPTION_NAMES),
    ).toEqual(["Samurai"]);
    expect(optionRowFacts(order, { kind: null, classTag: null, level: 2 }, OPTION_NAMES)).toEqual([
      "Cavalier, Samurai",
      "level 2",
    ]);
    expect(
      optionRowFacts(order, { kind: null, classTag: null, level: null }, OPTION_NAMES),
    ).toEqual([]);
  });

  it("round-trips class and level in a fixed order", () => {
    const filter: SearchFilter = {
      query: "",
      collection: "class-options",
      facets: {
        ...EMPTY_FACETS,
        "class-options": { kind: "Cleric subdomain", classTag: "cleric", level: 8 },
      },
    };
    const href = searchHref(filter);
    expect(href).toBe("#/?c=class-options&kind=Cleric+subdomain&class=cleric&level=8");
    expect(parseSearchQuery(href.replace(/^#\/\?/, ""))).toEqual(filter);
  });

  it("drops a malformed class or level from the URL", () => {
    expect(
      parseSearchQuery("c=class-options&class=%3Cb%3E&level=99").facets["class-options"],
    ).toEqual(EMPTY_FACETS["class-options"]);
    expect(
      parseSearchQuery("c=class-options&class=cleric&level=0").facets["class-options"],
    ).toEqual({ ...EMPTY_FACETS["class-options"], classTag: "cleric" });
  });

  it("clears class-option facets on leaving the collection", () => {
    const selection = { kind: "Cleric subdomain", classTag: "cleric", level: 8 } as const;
    const state = optionsWith(selection).facets;
    expect(keepFacets(state, "class-options")["class-options"]).toEqual(selection);
    expect(keepFacets(keepFacets(state, "feats"), "class-options")["class-options"]).toEqual(
      EMPTY_FACETS["class-options"],
    );
    expect(keepFacets(state, null)["class-options"]).toEqual(EMPTY_FACETS["class-options"]);
  });

  it("names the class and level that hid every option and clears the level", () => {
    const empty = explainEmptyResults(
      OPTION_ROWS,
      optionsWith({ kind: "Cavalier order", classTag: "cavalier", level: 1 }),
      OPTION_NAMES,
    );
    expect(empty.message).toBe(
      "No class options of the Cavalier order kind for the Cavalier class at or below level 1.",
    );
    expect(empty.actions.map((action) => action.label)).toEqual(["Clear level 1", "Clear filters"]);
    expect(
      searchIndex(OPTION_ROWS, empty.actions[0]!.filter, 50).entries.map((entry) => entry.name),
    ).toEqual(["Order of the Blossom"]);
  });
});
