/**
 * Stand-ins ("X counts as Y") — `stand-ins.ts` and `versatile-performance.ts`.
 *
 * Layers covered:
 *   1. `resolveSubstitution` / `collectStandIns` directly, against synthetic
 *      entries, so every slot and flag is a live code path.
 *   2. Ability and skill stand-ins end-to-end through `compute()`,
 *      hand-computed against real builds.
 *   3. `prereqStandIns`: virtual feats, class levels and prerequisite scores.
 */
import { describe, expect, it } from "bun:test";

import type { AbilityId, CharacterDoc, ItemInstance, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  collectStandIns,
  featNameSlug,
  ORACLE_REVELATIONS,
  performTypeOf,
  compute,
  prereqStandIns,
  resolveSubstitution,
  STAND_INS,
  type AbilityStandIn,
  type ActiveStandIn,
} from "../src/index.js";
import { buildRollData } from "../src/rolldata.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function makeDoc(over: {
  classes: { tag: string; level: number }[];
  abilities: CharacterDoc["abilities"];
  gear?: ItemInstance[];
  weapons?: WeaponInstance[];
  race?: string;
  build?: Partial<CharacterDoc["build"]>;
}): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: raceId(over.race ?? "Human"), classes: over.classes },
    abilities: over.abilities,
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: over.gear ?? [],
      ...(over.weapons ? { weapons: over.weapons } : {}),
      ...over.build,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

const MODS: Record<AbilityId, number> = { str: 2, dex: 1, con: 0, int: 5, wis: 3, cha: -1 };

function active(def: Omit<AbilityStandIn, "kind">, source = "Test Feature"): ActiveStandIn {
  return { kind: "ability", ...def, source };
}

/* ------------------------------------------------------- resolveSubstitution */

describe("resolveSubstitution", () => {
  it("returns the base ability when nothing substitutes", () => {
    const r = resolveSubstitution("ac", "dex", MODS, []);
    expect(r).toEqual({ ability: "dex", mod: 1 });
    expect(r.substitution).toBeUndefined();
  });

  it("substitutes a better ability and records its provenance", () => {
    const sub = active({ slot: "ac", from: "dex", to: "int" }, "Mind Over Metal");
    const r = resolveSubstitution("ac", "dex", MODS, [sub]);
    expect(r.ability).toBe("int");
    expect(r.mod).toBe(5);
    expect(r.substitution?.source).toBe("Mind Over Metal");
  });

  it("never makes the character worse off — a lower substituted mod loses", () => {
    // Cha -1 is worse than the Dex +1 it would replace, so Dex is kept.
    const sub = active({ slot: "ac", from: "dex", to: "cha" });
    expect(resolveSubstitution("ac", "dex", MODS, [sub])).toEqual({ ability: "dex", mod: 1 });
  });

  it("ignores a substitution written for a different base ability", () => {
    // "Wis in place of Str" must not fire on a weapon already using Dex.
    const sub = active({ slot: "attack.melee", from: "str", to: "wis" });
    expect(resolveSubstitution("attack.melee", "dex", MODS, [sub])).toEqual({
      ability: "dex",
      mod: 1,
    });
  });

  it("ignores a substitution written for a different slot", () => {
    const sub = active({ slot: "init", from: "dex", to: "int" });
    expect(resolveSubstitution("ac", "dex", MODS, [sub])).toEqual({ ability: "dex", mod: 1 });
  });

  it("takes the highest when two substitutions compete for one slot", () => {
    const wis = active({ slot: "ac", from: "dex", to: "wis" }, "Wis Feature");
    const int = active({ slot: "ac", from: "dex", to: "int" }, "Int Feature");
    const r = resolveSubstitution("ac", "dex", MODS, [wis, int]);
    expect(r.ability).toBe("int");
    expect(r.substitution?.source).toBe("Int Feature");
  });

  it("covers every slot", () => {
    for (const slot of ["ac", "init", "attack.melee", "attack.ranged", "damage.melee"] as const) {
      const sub = active({ slot, from: "str", to: "int" });
      expect(resolveSubstitution(slot, "str", MODS, [sub]).ability).toBe("int");
    }
  });
});

/* ------------------------------------------------------------ collectStandIns */

describe("collectStandIns", () => {
  const abilities = { str: 14, dex: 12, con: 12, int: 20, wis: 10, cha: 10 };
  const plate: ItemInstance = {
    equipped: true,
    name: "Full Plate",
    armor: { slot: "armor", ac: 9, maxDex: 1, acp: -6, type: 3 },
  };

  it("finds a class feature's substitution once its level is reached", () => {
    const doc = makeDoc({
      classes: [
        { tag: "fighter", level: 5 },
        { tag: "studentOfWar", level: 2 },
      ],
      abilities,
      gear: [plate],
    });
    const found = collectStandIns(doc, ref, buildRollData(doc, ref));
    expect(found).toHaveLength(1);
    expect(found[0]!.source).toBe("Mind Over Metal");
    expect(found[0]).toMatchObject({ kind: "ability", to: "int" });
  });

  it("does not find it below the granting level", () => {
    const doc = makeDoc({
      classes: [
        { tag: "fighter", level: 5 },
        { tag: "studentOfWar", level: 1 },
      ],
      abilities,
      gear: [plate],
    });
    expect(collectStandIns(doc, ref, buildRollData(doc, ref))).toHaveLength(0);
  });

  it("drops a substitution whose condition fails (Mind Over Metal needs armor or a shield)", () => {
    const doc = makeDoc({
      classes: [
        { tag: "fighter", level: 5 },
        { tag: "studentOfWar", level: 2 },
      ],
      abilities,
      gear: [],
    });
    expect(collectStandIns(doc, ref, buildRollData(doc, ref))).toHaveLength(0);
  });

  it("fires on a shield alone, with no body armor", () => {
    const doc = makeDoc({
      classes: [
        { tag: "fighter", level: 5 },
        { tag: "studentOfWar", level: 2 },
      ],
      abilities,
      gear: [
        {
          equipped: true,
          name: "Heavy Shield",
          armor: { slot: "shield", ac: 2, acp: -2, type: 1 },
        },
      ],
    });
    expect(collectStandIns(doc, ref, buildRollData(doc, ref))).toHaveLength(1);
  });

  it("Mind Over Metal is registered under the feature's exact authored name", () => {
    // The registry is keyed by name slug, so renaming the supplement feature
    // silently unwires the ability — this asserts the link both ways.
    expect(STAND_INS["mind-over-metal"]).toBeDefined();
    const feature = Object.values(ref.classFeatures).find((f) => f.name === "Mind Over Metal");
    expect(feature).toBeDefined();
  });
});

/* ------------------------------------------------------ end-to-end via compute */

describe("compute: Student of War Mind Over Metal", () => {
  // Fighter 5 / Student of War 2. Int 20 (+5), Dex 12 (+1).
  const abilities = { str: 14, dex: 12, con: 12, int: 20, wis: 10, cha: 10 };
  const breastplate: ItemInstance = {
    equipped: true,
    name: "Breastplate",
    armor: { slot: "armor", ac: 6, maxDex: 3, acp: -4, type: 2 },
  };
  const classes = [
    { tag: "fighter", level: 5 },
    { tag: "studentOfWar", level: 2 },
  ];

  it("substitutes Int for Dex in AC, capped by the armor's max Dex bonus", () => {
    const sheet = compute(makeDoc({ classes, abilities, gear: [breastplate] }), ref);
    // 10 base + 6 armor + 4 = 20. Int +5 is capped, but at 4 rather than the
    // breastplate's printed maxDex 3: Fighter 5 has Armor Training 1, which
    // raises the worn armor's max Dex bonus by 1.
    expect(sheet.ac.normal).toBe(20);
    const line = sheet.ac.components.find((c) => c.category === "dex");
    expect(line?.source).toBe("Intelligence (Mind Over Metal)");
    expect(line?.value).toBe(4);
  });

  it("uses the full Int bonus when the armor's cap is generous enough", () => {
    const doc = makeDoc({
      classes,
      abilities,
      gear: [
        {
          equipped: true,
          name: "Studded Leather",
          armor: { slot: "armor", ac: 3, maxDex: 5, acp: -1, type: 1 },
        },
      ],
    });
    // 10 base + 3 armor + 5 Int (maxDex 5 doesn't bind) = 18.
    expect(compute(doc, ref).ac.normal).toBe(18);
  });

  it("falls back to Dex with no armor or shield equipped", () => {
    const sheet = compute(makeDoc({ classes, abilities, gear: [] }), ref);
    expect(sheet.ac.normal).toBe(11); // 10 base + dex 1
    expect(sheet.ac.components.find((c) => c.category === "dex")?.source).toBe("Dexterity");
  });

  it("leaves CMD on Dexterity — the ability substitutes for AC only", () => {
    const sheet = compute(makeDoc({ classes, abilities, gear: [breastplate] }), ref);
    // 10 + bab 7 + str 2 + dex 1 (not Int) + size 0 = 20.
    expect(sheet.cmd).toBe(20);
  });

  it("leaves initiative and attack lines alone", () => {
    const sheet = compute(makeDoc({ classes, abilities, gear: [breastplate] }), ref);
    expect(sheet.initiative.total).toBe(1); // Dex, not Int
    expect(sheet.attack.melee.components.find((c) => c.type === "ability")?.source).toBe(
      "Strength",
    );
  });

  it("keeps a Weapon-Finesse'd Dex weapon on Dex — the substitution is AC-only", () => {
    const doc = makeDoc({
      classes,
      abilities,
      gear: [breastplate],
      weapons: [{ name: "Rapier", attackAbility: "dex", damageAbility: "none" }],
    });
    const attack = compute(doc, ref).attacks[0]!;
    expect(attack.attack.components.find((c) => c.type === "ability")?.source).toBe("Dexterity");
  });
});

/* ------------------------------------------------- flags and skill slots */

describe("resolveSubstitution: mandatory, keepPenalty, skill slots", () => {
  it("a mandatory substitution applies even when the replacing ability is lower", () => {
    // Psychic marauder's Skewed Mentality "uses her Charisma modifier on Will
    // saves instead of her Wisdom modifier": Cha -1 replaces Wis +3.
    const sub = active({ slot: "save.will", from: "wis", to: "cha", mandatory: true });
    expect(resolveSubstitution("save.will", "wis", MODS, [sub])).toMatchObject({
      ability: "cha",
      mod: -1,
    });
  });

  it("an optional substitution still competes against a mandatory one's result", () => {
    const forced = active({ slot: "skill.per", from: "wis", to: "cha", mandatory: true });
    const better = active({ slot: "skill.per", from: "wis", to: "int" }, "Optional");
    const r = resolveSubstitution("skill.per", "wis", MODS, [forced, better]);
    expect(r.ability).toBe("int");
    expect(r.substitution?.source).toBe("Optional");
  });

  it("keepPenalty applies the replaced ability's penalty on top", () => {
    // Graceful Athlete: Str -2 penalty and Dex +4 → +2.
    const mods = { ...MODS, str: -2, dex: 4 };
    const sub = active({ slot: "skill.clm", from: "str", to: "dex", keepPenalty: true });
    expect(resolveSubstitution("skill.clm", "str", mods, [sub]).mod).toBe(2);
  });

  it("a skill slot covers its group alias and parameterized family, nothing else", () => {
    const knowledge = active({ slot: "skill.knowledge", from: "int", to: "wis" });
    expect(resolveSubstitution("skill.kpl", "int", MODS, [knowledge]).ability).toBe("int");
    const wisMods = { ...MODS, wis: 6 };
    expect(resolveSubstitution("skill.kpl", "int", wisMods, [knowledge]).ability).toBe("wis");
    const profession = active({ slot: "skill.pro", from: "wis", to: "int" });
    expect(resolveSubstitution("skill.pro.herbalist", "wis", MODS, [profession]).ability).toBe(
      "int",
    );
    const perception = active({ slot: "skill.per", from: "wis", to: "int" });
    expect(resolveSubstitution("skill.sen", "wis", MODS, [perception]).ability).toBe("wis");
  });
});

/* ---------------------------------------- ability stand-ins through compute */

describe("compute: ability stand-ins on skills, saves and initiative", () => {
  const abilities = { str: 10, dex: 12, con: 10, int: 10, wis: 12, cha: 18 };

  it("Lore Keeper (APG, oracle Lore mystery): Cha replaces Int on every Knowledge skill", () => {
    const doc = makeDoc({
      classes: [{ tag: "oracle", level: 1 }],
      abilities,
      build: {
        oracleMystery: "lore",
        oracleRevelations: ["lore:loreKeeper"],
        skillRanks: { kar: 1 },
      },
    });
    const skills = compute(doc, ref).skills;
    // 1 rank + Cha 4 + class skill 3 (the Lore mystery's class skills) = 8.
    expect(skills.kar).toMatchObject({ ability: "cha", abilitySource: "Lore Keeper", total: 8 });
    // No ranks: Cha 4 alone.
    expect(skills.kpl).toMatchObject({ ability: "cha", total: 4 });
    expect(skills.per!.ability).toBe("wis");
  });

  it("Lore Keeper keeps Int when Int is the better modifier", () => {
    const doc = makeDoc({
      classes: [{ tag: "oracle", level: 1 }],
      abilities: { ...abilities, int: 14, cha: 8 },
      build: { oracleMystery: "lore", oracleRevelations: ["lore:loreKeeper"] },
    });
    const kar = compute(doc, ref).skills.kar!;
    expect(kar.ability).toBe("int");
    expect(kar.abilitySource).toBeUndefined();
  });

  it("Empiricist's Ceaseless Observation (ACG) forces Int onto Perception even when lower", () => {
    const doc = makeDoc({
      classes: [{ tag: "investigator", level: 2 }],
      abilities: { ...abilities, wis: 16, int: 10 },
      build: { archetypes: ["investigator:empiricist"] },
    });
    const skills = compute(doc, ref).skills;
    expect(skills.per).toMatchObject({ ability: "int", abilityMod: 0, total: 0 });
    expect(skills.umd).toMatchObject({ ability: "int" });
  });

  it("Graceful Athlete: Dex replaces Str on Climb, keeping the Str penalty", () => {
    const featId = Object.values(ref.feats).find((f) => f.name === "Graceful Athlete")!.id;
    const doc = makeDoc({
      classes: [{ tag: "fighter", level: 1 }],
      abilities: { ...abilities, str: 8, dex: 16 },
      build: { feats: [featId] },
    });
    // Dex +3, Str penalty -1, no ranks = +2.
    expect(compute(doc, ref).skills.clm).toMatchObject({ ability: "dex", total: 2 });
  });

  it("Skewed Mentality (Occult Origins, psychic marauder): Cha replaces Wis on Will", () => {
    const doc = makeDoc({
      classes: [{ tag: "psychic", level: 2 }],
      abilities: { ...abilities, wis: 18, cha: 8 },
      build: { archetypes: ["psychic:psychic-marauder"] },
    });
    // Good Will save at 2nd level +3, Cha -1 = +2 (Wis would have given +7).
    expect(compute(doc, ref).saves.will.total).toBe(2);
  });

  it("Lamplighter's Ready for the Revelation (ACG): Int replaces Dex on initiative", () => {
    const doc = makeDoc({
      classes: [{ tag: "investigator", level: 3 }],
      abilities: { ...abilities, int: 18, dex: 12 },
      build: { archetypes: ["investigator:lamplighter"] },
    });
    expect(compute(doc, ref).initiative.total).toBe(4);
  });
});

/* ---------------------------------------------------- Versatile Performance */

describe("compute: Versatile Performance (CRB p. 36)", () => {
  const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 };

  it("uses the Perform total in place of Bluff and Sense Motive when it is higher", () => {
    const doc = makeDoc({
      classes: [{ tag: "bard", level: 2 }],
      abilities,
      build: {
        skillRanks: { "prf.sing": 2 },
        versatilePerformance: { bard: ["prf.sing", "prf.dance"] },
      },
    });
    const skills = compute(doc, ref).skills;
    // Perform (sing): 2 ranks + Cha 3 + class skill 3 = 8. Bluff on its own
    // is Cha 3 with no ranks.
    expect(skills.blf).toMatchObject({
      total: 8,
      standIn: { skill: "prf.sing", source: "Versatile Performance", ownTotal: 3 },
    });
    expect(skills.sen!.total).toBe(8);
    // The second pick unlocks at 6th level.
    expect(skills.acr!.standIn).toBeUndefined();
    expect(skills.dip!.standIn).toBeUndefined();
  });

  it("makes a trained-only skill usable with no ranks", () => {
    const doc = makeDoc({
      classes: [{ tag: "bard", level: 6 }],
      abilities,
      build: {
        skillRanks: { "prf.percussion": 1 },
        versatilePerformance: { bard: ["prf.sing", "prf.percussion"] },
      },
    });
    const han = compute(doc, ref).skills.han!;
    // Perform (percussion): 1 + 3 + 3 = 7.
    expect(han).toMatchObject({ usable: true, total: 7, trainedOnly: true });
  });

  it("keeps the associated skill's own total when that is higher", () => {
    const doc = makeDoc({
      classes: [{ tag: "bard", level: 6 }],
      abilities,
      build: {
        skillRanks: { "prf.sing": 1, blf: 6 },
        versatilePerformance: { bard: ["prf.sing"] },
      },
    });
    const blf = compute(doc, ref).skills.blf!;
    // Bluff 6 + 3 + 3 = 12 beats Perform (sing) 1 + 3 + 3 = 7.
    expect(blf.total).toBe(12);
    expect(blf.standIn).toBeUndefined();
  });

  it("a skald can't pick a type outside the skald's five", () => {
    const doc = makeDoc({
      classes: [{ tag: "skald", level: 2 }],
      abilities,
      build: { skillRanks: { "prf.dance": 2 }, versatilePerformance: { skald: ["prf.dance"] } },
    });
    expect(compute(doc, ref).skills.acr!.standIn).toBeUndefined();
  });

  it("an archetype that trades the feature away (dirge bard) gets nothing", () => {
    const doc = makeDoc({
      classes: [{ tag: "bard", level: 6 }],
      abilities,
      build: {
        archetypes: ["bard:dirge-bard"],
        skillRanks: { "prf.sing": 6 },
        versatilePerformance: { bard: ["prf.sing"] },
      },
    });
    expect(compute(doc, ref).skills.blf!.standIn).toBeUndefined();
  });
});

describe("performTypeOf", () => {
  it("reads the type off the instance label", () => {
    expect(performTypeOf("prf.keyboard-instruments")).toBe("keyboard");
    expect(performTypeOf("prf.singing")).toBe("sing");
    expect(performTypeOf("prf.lute")).toBeUndefined();
    expect(performTypeOf("prf.sing-and-dance")).toBeUndefined();
    expect(performTypeOf("crf.sing")).toBeUndefined();
  });
});

/* ------------------------------------------------------------ prerequisites */

describe("prereqStandIns", () => {
  const abilities = { str: 10, dex: 10, con: 16, int: 10, wis: 10, cha: 13 };
  const totals = abilities;

  it("Martial Training (ACG): brawler levels count as fighter and monk levels", () => {
    const doc = makeDoc({
      classes: [
        { tag: "fighter", level: 2 },
        { tag: "brawler", level: 3 },
      ],
      abilities,
    });
    const p = prereqStandIns(doc, ref);
    expect(p.classLevel("fighter", false)).toEqual({
      value: 5,
      own: 2,
      via: ["Martial Training"],
    });
    expect(p.classLevel("monk", false).value).toBe(3);
  });

  it("magus Fighter Training (UM) counts half magus level from 10th", () => {
    expect(
      prereqStandIns(makeDoc({ classes: [{ tag: "magus", level: 9 }], abilities }), ref).classLevel(
        "fighter",
        false,
      ).value,
    ).toBe(0);
    expect(
      prereqStandIns(
        makeDoc({ classes: [{ tag: "magus", level: 12 }], abilities }),
        ref,
      ).classLevel("fighter", false).value,
    ).toBe(6);
  });

  it("a kensai's Fighter Training overlaps the magus's own rather than adding to it", () => {
    const doc = makeDoc({
      classes: [{ tag: "magus", level: 12 }],
      abilities,
      build: { archetypes: ["magus:kensai"] },
    });
    // Kensai: magus level -3 = 9, beating the base feature's 6.
    expect(prereqStandIns(doc, ref).classLevel("fighter", false).value).toBe(9);
  });

  it("an unchained monk's levels count as monk levels", () => {
    const doc = makeDoc({ classes: [{ tag: "monkUnchained", level: 5 }], abilities });
    expect(prereqStandIns(doc, ref).classLevel("monk", false).value).toBe(5);
  });

  it("swashbuckler levels count as fighter levels for combat feats only", () => {
    const p = prereqStandIns(
      makeDoc({ classes: [{ tag: "swashbuckler", level: 4 }], abilities }),
      ref,
    );
    expect(p.classLevel("fighter", true).value).toBe(4);
    expect(p.classLevel("fighter", false).value).toBe(0);
  });

  it("Kinetic Warrior (Occult Origins): counts as Combat Expertise, Con for Int on combat feats", () => {
    const doc = makeDoc({
      classes: [{ tag: "kineticist", level: 1 }],
      abilities,
      build: { archetypes: ["kineticist:kinetic-knight"] },
    });
    const p = prereqStandIns(doc, ref);
    expect(p.feats.get("combat-expertise")).toBe("Kinetic Warrior");
    expect(p.abilityScore("int", totals, true)).toEqual({
      value: 16,
      own: 10,
      via: ["Kinetic Warrior"],
    });
    expect(p.abilityScore("int", totals, false)).toEqual({ value: 10, own: 10, via: [] });
  });

  it("Brawler's Cunning (ACG): Int counts as 13 for combat feats", () => {
    const p = prereqStandIns(makeDoc({ classes: [{ tag: "brawler", level: 1 }], abilities }), ref);
    expect(p.abilityScore("int", totals, true).value).toBe(13);
    expect(p.abilityScore("int", totals, false).value).toBe(10);
  });

  it("Powerful Presence (human alternate racial trait): Cha 2 higher for any feat", () => {
    const doc = makeDoc({
      classes: [{ tag: "fighter", level: 1 }],
      abilities,
      build: { vendoredRacialTraits: ["eomWW6BaxOUSLd6M"] },
    });
    expect(prereqStandIns(doc, ref).abilityScore("cha", totals, false)).toEqual({
      value: 15,
      own: 13,
      via: ["Powerful Presence"],
    });
  });

  it("Claw Attack (tengu alternate racial trait) counts as Improved Unarmed Strike", () => {
    const doc = makeDoc({
      classes: [{ tag: "fighter", level: 1 }],
      abilities,
      race: "Tengu",
      build: { vendoredRacialTraits: ["NuCT6chK7Td1ef47"] },
    });
    expect(prereqStandIns(doc, ref).feats.has("improved-unarmed-strike")).toBe(true);
  });

  it("every registry key names a real entry, so a data rename can't silently unwire one", () => {
    const keys = new Set<string>();
    for (const f of Object.values(ref.classFeatures)) {
      keys.add(featNameSlug(f.name));
      if (f.uuid) keys.add(f.uuid);
    }
    for (const id of Object.keys(ref.archetypeFeatures)) keys.add(id);
    for (const id of Object.keys(ref.racialTraits)) keys.add(id);
    for (const id of Object.keys(ref.traits)) keys.add(id);
    for (const f of Object.values(ref.feats)) keys.add(featNameSlug(f.name));
    for (const r of Object.values(ORACLE_REVELATIONS)) keys.add(featNameSlug(r.name));
    for (const key of Object.keys(STAND_INS)) expect(keys.has(key), key).toBe(true);
  });
});
