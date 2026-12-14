import { describe, expect, it } from "bun:test";

import {
  decodeIndex,
  encodeIndex,
  rleDecode,
  rleEncode,
  type IndexEntry,
  type RefIndex,
} from "../src/shared/indexCodec.js";
import { spellFacetMatches, spellSearchBits } from "../src/shared/spellFacets.js";
import {
  armorProficiency,
  armorSearchBits,
  armorSlot,
  gearPriceCp,
  itemMagic,
  itemSearchBits,
  itemSlot,
  weaponCategory,
  weaponProficiency,
  weaponSearchBits,
} from "../src/shared/gearFacets.js";
import {
  monsterCreatureType,
  monsterCrUnits,
  monsterEnvironmentTerms,
  monsterSearchBits,
  monsterSize,
} from "../src/shared/monsterFacets.js";
import { EMPTY_FACETS } from "../src/model/searchFacets.js";

const META = {
  contentVersion: "13.351",
  dataVersion: "11.11+abc",
  generatedAt: "2026-01-01T00:00:00.000Z",
};

const TAGS = ["bard", "summonerUnchained", "wizard"];

function index(entries: IndexEntry[]): RefIndex {
  return {
    meta: META,
    entries,
    buckets: { spells: 95, feats: 112, conditions: 1 },
    ladders: [["shaken", "frightened", "panicked"]],
    rulesRoot: "root",
    rulesChapters: ["rrr"],
    classNames: { summonerUnchained: "Summoner (Unchained)" },
    classTags: TAGS,
  };
}

const ENTRIES: IndexEntry[] = [
  {
    id: "aaa",
    name: "Fireball",
    collection: "spells",
    facet: "Evocation",
    level: 3,
    classLevels: [["wizard", 3]],
  },
  {
    id: "bbb",
    name: "Mirror Image",
    collection: "spells",
    facet: "Illusion",
    level: 2,
    classLevels: [
      ["bard", 2],
      ["summonerUnchained", 1],
      ["wizard", 2],
    ],
  },
  // A domain-only spell: no class lists it, so it carries no class data.
  { id: "ddd", name: "Bolt of Glory", collection: "spells", facet: "Evocation", level: 6 },
  { id: "ccc", name: "Power Attack", collection: "feats", facet: "Combat", level: -1 },
  { id: "shaken", name: "Shaken", collection: "conditions", facet: "Condition", level: -1 },
  { id: "rrr", name: "Charge", collection: "rules", facet: "Combat Rules", level: -1 },
  {
    id: "rrr",
    name: "Holding the Charge",
    collection: "rules",
    facet: "in Charge",
    level: -1,
    anchor: "holding-the-charge",
  },
];

describe("rle", () => {
  it("round-trips", () => {
    for (const values of [[], [0], [0, 0, 0, 1, 1, 2], [-1, -1, 5, -1]]) {
      expect(rleDecode(rleEncode(values))).toEqual(values);
    }
  });

  it("collapses runs to a pair per run", () => {
    expect(rleEncode([0, 0, 0, 1, 1])).toEqual([0, 3, 1, 2]);
  });
});

describe("encodeIndex / decodeIndex", () => {
  it("round-trips every field", () => {
    const decoded = decodeIndex(encodeIndex(index(ENTRIES)));
    expect(decoded.entries).toEqual(ENTRIES);
    expect(decoded.meta).toEqual(META);
    expect(decoded.buckets).toEqual({ spells: 95, feats: 112, conditions: 1 });
    expect(decoded.ladders).toEqual([["shaken", "frightened", "panicked"]]);
    expect(decoded.classNames).toEqual({ summonerUnchained: "Summoner (Unchained)" });
  });

  it("survives a JSON round-trip (the actual wire path)", () => {
    const wire = JSON.parse(JSON.stringify(encodeIndex(index(ENTRIES))));
    expect(decodeIndex(wire).entries).toEqual(ENTRIES);
  });

  it("encodes columnar arrays, one slot per entry", () => {
    const encoded = encodeIndex(index(ENTRIES));
    expect(encoded.ids).toEqual(["aaa", "bbb", "ddd", "ccc", "shaken", "rrr", "rrr"]);
    expect(encoded.names).toEqual([
      "Fireball",
      "Mirror Image",
      "Bolt of Glory",
      "Power Attack",
      "Shaken",
      "Charge",
      "Holding the Charge",
    ]);
    // spells (code 0) ×3, feats (code 1) ×1, conditions (code 5) ×1, rules (code 8) ×2
    expect(encoded.coll).toEqual([0, 3, 1, 1, 5, 1, 8, 2]);
  });

  it("stores class levels as tag index plus level, only on rows that have them", () => {
    const encoded = encodeIndex(index(ENTRIES));
    expect(encoded.rowMeta).toEqual(["23", "02,11,22"]);
    // Rows 0-1 carry meta; the domain-only spell and everything after do not.
    expect(encoded.metaRuns).toEqual([1, 2, 0, 5]);
  });

  it("leaves a spell no class lists without class data", () => {
    const wire = JSON.parse(JSON.stringify(encodeIndex(index(ENTRIES))));
    const decoded = decodeIndex(wire).entries;
    expect(decoded.find((e) => e.id === "ddd")?.classLevels).toBeUndefined();
    expect(decoded.find((e) => e.id === "bbb")?.classLevels).toEqual([
      ["bard", 2],
      ["summonerUnchained", 1],
      ["wizard", 2],
    ]);
  });

  it("retains multiple casting units and qualified saves on a spell without class metadata", () => {
    const spellBits = spellSearchBits({
      school: "ill",
      actions: [
        {
          id: "first",
          activation: { type: "standard" },
          save: { description: "Will disbelief (object)" },
        },
        { id: "second", activation: { type: "minute", cost: 10 } },
      ],
    });
    const row = { ...ENTRIES[2]!, spellBits };
    const [decoded, missing] = decodeIndex(encodeIndex(index([row, ENTRIES[2]!]))).entries;
    for (const time of ["standard", "minute"] as const) {
      const filters = { school: "ill", time, save: "will" } as const;
      expect(spellFacetMatches(decoded?.spellBits ?? 0, filters)).toBe(true);
      expect(spellFacetMatches(missing?.spellBits ?? 0, filters)).toBe(false);
    }
    expect(
      spellFacetMatches(missing?.spellBits ?? 0, { ...EMPTY_FACETS.spells, save: "none" }),
    ).toBe(false);
    expect(decoded?.classLevels).toBeUndefined();
  });

  it("refuses a class tag or level the wire format cannot name", () => {
    const strange = (classLevels: IndexEntry["classLevels"]) =>
      index([{ ...ENTRIES[0]!, classLevels }]);
    expect(() => encodeIndex(strange([["unlisted", 1]]))).toThrow("unlisted");
    expect(() => encodeIndex(strange([["wizard", 10]]))).toThrow("level 10");
  });

  it("keeps anchors on exactly the rows that had them, across sparse gaps", () => {
    const sparse: IndexEntry[] = [
      { ...ENTRIES[4]!, anchor: "first" },
      ENTRIES[0]!,
      ENTRIES[1]!,
      { ...ENTRIES[4]!, anchor: "fourth" },
      { ...ENTRIES[4]!, anchor: "fifth" },
    ];
    const wire = JSON.parse(JSON.stringify(encodeIndex(index(sparse))));
    expect(decodeIndex(wire).entries).toEqual(sparse);
  });

  it("drops rows whose collection code this build does not know", () => {
    const encoded = encodeIndex(index(ENTRIES));
    encoded.coll = [0, 1, 99, 4, 8, 2];
    const decoded = decodeIndex(encoded);
    expect(decoded.entries.map((e) => e.id)).toEqual(["aaa", "rrr", "rrr"]);
    // Anchors stay pinned to their own rows when earlier rows are dropped.
    expect(decoded.entries.map((e) => e.anchor)).toEqual([
      undefined,
      undefined,
      "holding-the-charge",
    ]);
  });

  it("handles an empty index", () => {
    expect(decodeIndex(encodeIndex(index([]))).entries).toEqual([]);
  });
});

describe("monster row metadata", () => {
  const monster = (patch: Parameters<typeof monsterSearchBits>[0]): IndexEntry => ({
    id: "m",
    name: "M",
    collection: "monsters",
    facet: "CR 1/3 · Medium undead",
    level: -1,
    monsterBits: monsterSearchBits(patch),
  });

  it("round-trips CR, type, size and terrain through the wire", () => {
    const row = monster({
      cr: "1/3",
      creatureType: "undead",
      size: "Medium",
      environment: "temperate forests or plains",
    });
    const [decoded] = decodeIndex(encodeIndex(index([row]))).entries;
    expect(decoded?.monsterBits).toBe(row.monsterBits);
    const bits = decoded?.monsterBits ?? 0;
    expect(monsterCrUnits(bits)).toBe(8);
    expect(monsterCreatureType(bits)).toBe("undead");
    expect(monsterSize(bits)).toBe("Medium");
    expect(monsterEnvironmentTerms(bits)).toEqual(["forest", "plains"]);
  });

  it("keeps a third below a half and two below ten", () => {
    expect(monsterCrUnits(monsterSearchBits({ cr: "1/3" }))).toBe(8);
    expect(monsterCrUnits(monsterSearchBits({ cr: "1/2" }))).toBe(12);
    expect(monsterCrUnits(monsterSearchBits({ cr: "2" }))).toBe(48);
    expect(monsterCrUnits(monsterSearchBits({ cr: "10" }))).toBe(240);
  });

  it("records nothing for a statblock with no CR, type, size or environment", () => {
    const row = monster({ cr: "" });
    expect(row.monsterBits).toBe(0);
    const encoded = encodeIndex(index([row]));
    expect(encoded.rowMeta).toEqual([]);
    expect(encoded.metaRuns).toEqual([0, 1]);
    expect(decodeIndex(encoded).entries[0]?.monsterBits).toBeUndefined();
  });

  it("refuses a CR the wire format cannot name", () => {
    expect(() => monsterSearchBits({ cr: "1/16" })).toThrow("1/16");
  });

  it("refuses CR text that also prints a mythic rank", () => {
    expect(() => monsterSearchBits({ cr: "10/MR 4" })).toThrow("10/MR 4");
  });

  it("reads 'any' as anywhere only when no terrain follows it", () => {
    const terms = (environment: string) =>
      monsterEnvironmentTerms(monsterSearchBits({ cr: "1", environment }));
    expect(terms("any underground")).toEqual(["underground"]);
    expect(terms("any cold or temperate forests")).toEqual(["forest"]);
    expect(terms("any (the Abyss)")).toEqual(["any"]);
    expect(terms("any land (usually jungles or underground)")).toEqual([
      "any",
      "jungle",
      "underground",
    ]);
  });

  it("ignores place names, exceptions and negated climates", () => {
    const terms = (environment: string) =>
      monsterEnvironmentTerms(monsterSearchBits({ cr: "1", environment }));
    expect(terms("any underground (except water)")).toEqual(["underground"]);
    expect(terms("any non-cold underground")).toEqual(["underground"]);
    expect(terms("any (Plane of Water)")).toEqual(["any"]);
    expect(terms("any (ruins or graveyards)")).toEqual(["any"]);
    expect(terms("tropical jungles (Mediogalti Island)")).toEqual(["jungle"]);
  });
});

describe("gear row metadata", () => {
  const item = (patch: Parameters<typeof itemSearchBits>[0]): IndexEntry => ({
    id: "i",
    name: "I",
    collection: "items",
    facet: "",
    level: -1,
    itemBits: itemSearchBits(patch),
  });

  const weapon = (patch: Parameters<typeof weaponSearchBits>[0]): IndexEntry => ({
    id: "w",
    name: "W",
    collection: "weapons",
    facet: "",
    level: -1,
    weaponBits: weaponSearchBits(patch),
  });

  const armor = (patch: Parameters<typeof armorSearchBits>[0]): IndexEntry => ({
    id: "a",
    name: "A",
    collection: "armors",
    facet: "",
    level: -1,
    armorBits: armorSearchBits(patch),
  });

  it("round-trips an item's price, slot and magic status", () => {
    const row = item({ price: 8000, slot: "ring", subType: "wondrous", cl: 6 });
    const [decoded] = decodeIndex(encodeIndex(index([row]))).entries;
    expect(decoded?.itemBits).toBe(row.itemBits);
    const bits = decoded?.itemBits ?? 0;
    expect(gearPriceCp(bits)).toBe(800000);
    expect(itemSlot(bits)).toBe("ring");
    expect(itemMagic(bits)).toBe(true);
  });

  it("keeps a free item distinct from one with no price", () => {
    const free = item({ price: 0, subType: "gear" });
    const unpriced = item({ subType: "gear" });
    expect(gearPriceCp(free.itemBits!)).toBe(0);
    expect(gearPriceCp(unpriced.itemBits!)).toBeNull();
    expect(free.itemBits).not.toBe(unpriced.itemBits);
    // Nothing recorded at all means no rowMeta string, and the decoder leaves it undefined.
    expect(unpriced.itemBits).toBe(0);
    const encoded = encodeIndex(index([unpriced]));
    expect(encoded.rowMeta).toEqual([]);
    expect(decodeIndex(encoded).entries[0]?.itemBits).toBeUndefined();
  });

  it("keeps fractional gp exact", () => {
    for (const [price, cp] of [
      [0.01, 1],
      [0.1, 10],
      [0.2, 20],
      [0.5, 50],
    ] as const) {
      expect(gearPriceCp(item({ price, subType: "gear" }).itemBits!)).toBe(cp);
    }
  });

  it("keeps a slotless item distinct from one with no slot recorded", () => {
    expect(itemSlot(item({ slot: "slotless", subType: "wondrous" }).itemBits!)).toBe("slotless");
    expect(itemSlot(item({ subType: "gear" }).itemBits!)).toBeNull();
    // A compound recorded slot matches no single body slot.
    expect(itemSlot(item({ slot: "neck or shoulders", subType: "wondrous" }).itemBits!)).toBeNull();
  });

  it("reads magic from a magic-item subtype even without an aura", () => {
    expect(itemMagic(item({ subType: "wondrous" }).itemBits!)).toBe(true);
    expect(itemMagic(item({ subType: "gear" }).itemBits!)).toBe(false);
    expect(itemMagic(item({ subType: "adventuring" }).itemBits!)).toBe(false);
  });

  it("refuses a negative price", () => {
    expect(() => itemSearchBits({ price: -1, subType: "gear" })).toThrow("price");
  });

  it("round-trips a weapon's price, proficiency and category", () => {
    const row = weapon({ price: 15, proficiency: "martial", category: "melee" });
    const [decoded] = decodeIndex(encodeIndex(index([row]))).entries;
    expect(decoded?.weaponBits).toBe(row.weaponBits);
    const bits = decoded?.weaponBits ?? 0;
    expect(gearPriceCp(bits)).toBe(1500);
    expect(weaponProficiency(bits)).toBe("martial");
    expect(weaponCategory(bits)).toBe("melee");
  });

  it("tells a simple ranged weapon from a martial melee one", () => {
    const simple = weaponSearchBits({ price: 35, proficiency: "simple", category: "ranged" });
    const martial = weaponSearchBits({ price: 15, proficiency: "martial", category: "melee" });
    expect(weaponProficiency(simple)).toBe("simple");
    expect(weaponCategory(simple)).toBe("ranged");
    expect(weaponProficiency(martial)).toBe("martial");
    expect(weaponCategory(martial)).toBe("melee");
  });

  it("round-trips an armor's price, slot and proficiency", () => {
    const row = armor({ price: 1500, slot: "armor", proficiency: "heavyArmor" });
    const [decoded] = decodeIndex(encodeIndex(index([row]))).entries;
    expect(decoded?.armorBits).toBe(row.armorBits);
    const bits = decoded?.armorBits ?? 0;
    expect(gearPriceCp(bits)).toBe(150000);
    expect(armorSlot(bits)).toBe("armor");
    expect(armorProficiency(bits)).toBe("heavyArmor");
  });

  it("tells a shield from body armor", () => {
    const shield = armorSearchBits({ price: 30, slot: "shield", proficiency: "towerShield" });
    expect(armorSlot(shield)).toBe("shield");
    expect(armorProficiency(shield)).toBe("towerShield");
  });
});

describe("feat prerequisite row metadata", () => {
  const featRow = (facts: IndexEntry["featPrereqs"]): IndexEntry => ({
    id: "cleave",
    name: "Cleave",
    collection: "feats",
    facet: "Combat",
    level: -1,
    ...(facts ? { featPrereqs: facts } : {}),
  });

  it("round-trips required feats, alternatives, BAB and abilities", () => {
    const row = featRow({
      required: ["power-attack"],
      anyOf: [["catch-off-guard", "throw-anything"]],
      bab: 4,
      abilities: [
        { ability: "str", min: 13 },
        { ability: "int", min: 13 },
      ],
    });
    const encoded = encodeIndex(index([row]));
    expect(encoded.rowMeta).toEqual([
      "power-attack;catch-off-guard,throw-anything;4;str:13,int:13",
    ]);
    expect(decodeIndex(JSON.parse(JSON.stringify(encoded))).entries).toEqual([row]);
  });

  it("keeps a recorded BAB of zero distinct from no BAB", () => {
    const zero = featRow({ required: [], anyOf: [], bab: 0, abilities: [] });
    const none = featRow(undefined);
    const [decodedZero, decodedNone] = decodeIndex(encodeIndex(index([zero, none]))).entries;
    expect(decodedZero?.featPrereqs).toEqual({
      required: [],
      anyOf: [],
      bab: 0,
      abilities: [],
    });
    expect(decodedNone?.featPrereqs).toBeUndefined();
    expect(encodeIndex(index([none])).rowMeta).toEqual([]);
  });

  it("refuses an id that would break the wire format", () => {
    expect(() =>
      encodeIndex(index([featRow({ required: ["a,b"], anyOf: [], abilities: [] })])),
    ).toThrow("a,b");
  });
});

describe("class-option row metadata", () => {
  const optionRow = (patch: Partial<IndexEntry>): IndexEntry => ({
    id: "order-of-the-blossom",
    name: "Order of the Blossom",
    collection: "class-options",
    facet: "Cavalier order",
    level: -1,
    ...patch,
  });

  it("round-trips the owning classes and a recorded level", () => {
    const row = optionRow({ optionClasses: ["cavalier", "samurai"], optionLevel: 2 });
    const encoded = encodeIndex(index([row]));
    expect(encoded.rowMeta).toEqual(["cavalier,samurai;2"]);
    expect(decodeIndex(JSON.parse(JSON.stringify(encoded))).entries).toEqual([row]);
  });

  it("keeps an unknown level distinct from level 1", () => {
    const unknown = optionRow({ optionClasses: ["witch"] });
    const first = optionRow({
      id: "cackle",
      name: "Cackle",
      optionClasses: ["witch"],
      optionLevel: 1,
    });
    const [decodedUnknown, decodedFirst] = decodeIndex(
      encodeIndex(index([unknown, first])),
    ).entries;
    expect(decodedUnknown?.optionLevel).toBeUndefined();
    expect(decodedFirst?.optionLevel).toBe(1);
  });

  it("writes no metadata for a row with neither classes nor a level", () => {
    expect(encodeIndex(index([optionRow({})])).rowMeta).toEqual([]);
  });
});
