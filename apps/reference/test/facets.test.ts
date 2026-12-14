import type { ConditionDef } from "@pf1/engine";
import type { ArmorRef, Feat, Item, Monster, MonsterTemplate, Spell, WeaponRef } from "@pf1/schema";
import { describe, expect, it } from "bun:test";

import {
  armorFacet,
  conditionFacet,
  featFacet,
  featFacetTags,
  itemFacet,
  monsterFacet,
  monsterTemplateFacet,
  spellClassLevels,
  spellFacet,
  weaponFacet,
} from "../src/shared/facets.js";

describe("spellFacet", () => {
  const fireball: Spell = {
    id: "fireball",
    name: "Fireball",
    uuid: "Compendium.pf1.spells.Item.fireball",
    level: 3,
    school: "evo",
    descriptors: ["fire"],
    sr: "yes",
    components: { verbal: true, somatic: true, material: true },
    learnedAt: { class: { wizard: 3, sorcerer: 3 } },
    actions: [],
  };

  it("is the full school name; levels live in the row's class data", () => {
    expect(spellFacet(fireball)).toBe("Evocation");
  });

  it("falls back to a generic label when the school is missing", () => {
    expect(spellFacet({ ...fireball, school: undefined })).toBe("Spell");
  });
});

describe("spellClassLevels", () => {
  const spell = {
    learnedAt: { class: { wizard: 3, summonerUnchained: 3, bard: 2 }, domain: { Fire: 3 } },
  } as unknown as Spell;

  it("lists every class tag with its level, ordered by tag, ignoring domains", () => {
    expect(spellClassLevels(spell)).toEqual([
      ["bard", 2],
      ["summonerUnchained", 3],
      ["wizard", 3],
    ]);
  });

  it("is empty for a spell no class lists", () => {
    expect(spellClassLevels({ learnedAt: { class: {} } } as unknown as Spell)).toEqual([]);
  });
});

describe("featFacet", () => {
  it("shows the feat's tags", () => {
    const feat: Feat = {
      id: "power-attack",
      name: "Power Attack",
      uuid: "Compendium.pf1.feats.Item.powerattack",
      tags: ["Combat"],
      prerequisites: { abilities: [], feats: [], skills: [] },
    };
    expect(featFacet(feat)).toBe("Combat");
  });

  it("falls back to the collection name when untagged", () => {
    const feat: Feat = {
      id: "x",
      name: "X",
      uuid: "u",
      tags: [],
      prerequisites: { abilities: [], feats: [], skills: [] },
    };
    expect(featFacet(feat)).toBe("Feat");
  });

  it("lists a tag the data repeats once, so each feat counts once toward its type", () => {
    const feat: Feat = {
      id: "illusive-gnome-style",
      name: "Illusive Gnome Style",
      uuid: "u",
      tags: ["Combat", "Style", "Combat", "Racial"],
      prerequisites: { abilities: [], feats: [], skills: [] },
    };
    expect(featFacetTags(featFacet(feat))).toEqual(["Combat", "Style", "Racial"]);
  });
});

describe("weaponFacet", () => {
  it("shows damage, crit, and how you get to use it", () => {
    const longsword: WeaponRef = {
      id: "longsword",
      name: "Longsword",
      uuid: "u",
      damageDice: "1d8",
      critRange: 19,
      critMult: 2,
      category: "melee",
      attackAbility: "str",
      proficiency: "martial",
    };
    expect(weaponFacet(longsword)).toBe("1d8 19–20/×2 · martial melee");
  });

  it("writes a natural-20 threat range as the multiplier alone", () => {
    const club: WeaponRef = {
      id: "club",
      name: "Club",
      uuid: "u",
      damageDice: "1d6",
      category: "melee",
      attackAbility: "str",
      proficiency: "simple",
    };
    expect(weaponFacet(club)).toBe("1d6 ×2 · simple melee");
  });

  it("adds the price so a row answers a shopping question", () => {
    const longsword: WeaponRef = {
      id: "longsword",
      name: "Longsword",
      uuid: "u",
      damageDice: "1d8",
      critRange: 19,
      critMult: 2,
      category: "melee",
      attackAbility: "str",
      proficiency: "martial",
      price: 15,
    };
    expect(weaponFacet(longsword)).toBe("1d8 19–20/×2 · martial melee · 15 gp");
  });
});

describe("armorFacet", () => {
  it("shows AC, the Dex cap, and the check penalty", () => {
    const chain: ArmorRef = {
      id: "chain-shirt",
      name: "Chain Shirt",
      uuid: "u",
      slot: "armor",
      ac: 4,
      maxDex: 4,
      acp: 2,
    };
    expect(armorFacet(chain)).toBe("+4 AC · max Dex +4 · ACP -2");
  });

  it("omits a zero check penalty", () => {
    const buckler: ArmorRef = {
      id: "b",
      name: "Buckler",
      uuid: "u",
      slot: "shield",
      ac: 1,
      acp: 0,
    };
    expect(armorFacet(buckler)).toBe("+1 AC");
  });

  it("names the proficiency and price a shopper filters on", () => {
    const plate: ArmorRef = {
      id: "full-plate",
      name: "Full Plate",
      uuid: "u",
      slot: "armor",
      ac: 9,
      maxDex: 1,
      acp: 6,
      proficiency: "heavyArmor",
      price: 1500,
    };
    expect(armorFacet(plate)).toBe("+9 AC · max Dex +1 · ACP -6 · heavy armor · 1,500 gp");
  });
});

describe("itemFacet", () => {
  it("marks an item magic from its aura, caster level or a magic-item subtype", () => {
    const ring: Item = {
      id: "ring",
      name: "Ring of Protection +2",
      uuid: "u",
      subType: "wondrous",
      slot: "ring",
      price: 8000,
      cl: 6,
      aura: { school: "abj" },
      changes: [],
      contextNotes: [],
    };
    expect(itemFacet(ring)).toBe("8,000 gp · ring · magic");
    const implant: Item = {
      id: "antennae",
      name: "Antennae",
      uuid: "u",
      subType: "wondrous",
      slot: "eyes",
      price: 70000,
      changes: [],
      contextNotes: [],
    };
    expect(itemFacet(implant)).toBe("70,000 gp · eyes · magic");
  });

  it("falls back to the subType when an item has no slot, and stays mundane", () => {
    const rope: Item = {
      id: "rope",
      name: "Rope, hempen (50 ft.)",
      uuid: "u",
      subType: "adventuring",
      price: 1,
      changes: [],
      contextNotes: [],
    };
    expect(itemFacet(rope)).toBe("1 gp · adventuring");
  });
});

describe("conditionFacet", () => {
  it("labels the collection — a condition's summary is the detail page's job", () => {
    const shaken: ConditionDef = {
      id: "shaken",
      name: "Shaken",
      summary: "-2 penalty on attack rolls, saving throws, and skill checks.",
      changes: [],
    };
    expect(conditionFacet(shaken)).toBe("Condition");
  });
});

describe("monsterFacet", () => {
  it("shows CR plus size and type", () => {
    const monster: Monster = {
      id: "m",
      name: "Testbeast",
      uuid: "u",
      cr: "5",
      size: "Large",
      creatureType: "magical beast",
    };
    expect(monsterFacet(monster)).toBe("CR 5 · Large magical beast");
  });

  it("appends the mythic rank and tolerates a missing size/type", () => {
    const monster: Monster = {
      id: "m",
      name: "Mythic Testbeast",
      uuid: "u",
      cr: "9",
      mythicRank: 3,
    };
    expect(monsterFacet(monster)).toBe("CR 9/MR 3");
  });
});

describe("monsterTemplateFacet", () => {
  it("shows the CR adjustment and template kind", () => {
    const template: MonsterTemplate = {
      id: "t",
      name: "Celestial",
      uuid: "u",
      cr: "+0 or +1",
      simple: true,
      acquired: true,
    };
    expect(monsterTemplateFacet(template)).toBe("CR +0 or +1 · simple template");
  });
});
