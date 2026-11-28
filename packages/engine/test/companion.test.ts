import { describe, expect, it } from "bun:test";

import type { CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { buildRollData, companionEffectiveLevel, deriveCompanion } from "../src/index.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function makeDoc(overrides: {
  classes: { tag: string; level: number }[];
  animalCompanion?: CharacterDoc["build"]["animalCompanion"];
  activeBuffs?: CharacterDoc["live"]["activeBuffs"];
  sharedBuffIds?: string[];
  /** The companion's OWN active conditions, independent of the master's `live.conditions`. */
  companionConditions?: string[];
}): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Master",
      race: raceId("Human"),
      classes: overrides.classes,
    },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      animalCompanion: overrides.animalCompanion,
    },
    live: {
      hp: { current: 1, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: overrides.activeBuffs ?? [],
      resources: {},
      animalCompanion:
        overrides.sharedBuffIds || overrides.companionConditions
          ? {
              sharedBuffIds: overrides.sharedBuffIds,
              conditions: overrides.companionConditions,
            }
          : undefined,
    },
  } as CharacterDoc;
}

describe("deriveCompanion (druid-7 wolf, hand-computed fixture)", () => {
  const doc = makeDoc({
    classes: [{ tag: "druid", level: 7 }],
    animalCompanion: { speciesId: "wolf", name: "Fang", source: ["nature-bond"] },
  });
  const rollData = buildRollData(doc, ref);
  const wolf = deriveCompanion(doc, rollData);

  it("derives a companion at effective level 7", () => {
    expect(wolf).toBeDefined();
    expect(wolf!.level).toBe(7);
    expect(companionEffectiveLevel(doc)).toBe(7);
  });

  it("HD 6, BAB +4 (3/4 HD)", () => {
    expect(wolf!.hd).toBe(6);
    expect(wolf!.bab).toBe(4);
  });

  it("Saves: Fort +7, Ref +8, Will +3 (good/good/poor at HD 6 + ability mods)", () => {
    expect(wolf!.saves.fort).toBe(7);
    expect(wolf!.saves.ref).toBe(8);
    expect(wolf!.saves.will).toBe(3);
  });

  it("grown to Large at level 4+: Str 16, Dex 17, Con 15 (base + table adj + default ASI to Str)", () => {
    expect(wolf!.size).toBe("lg");
    expect(wolf!.abilities.str).toEqual({ score: 16, mod: 3 });
    expect(wolf!.abilities.dex).toEqual({ score: 17, mod: 3 });
    expect(wolf!.abilities.con).toEqual({ score: 15, mod: 2 });
  });

  it("Natural armor 5 (species 1 + table adj 4); AC 17, touch 12, flat-footed 14", () => {
    expect(wolf!.naturalArmor).toBe(5);
    expect(wolf!.ac.normal).toBe(17);
    expect(wolf!.ac.touch).toBe(12);
    expect(wolf!.ac.flatFooted).toBe(14);
  });

  it("CMB +8, CMD 21", () => {
    expect(wolf!.cmb).toBe(8);
    expect(wolf!.cmd).toBe(21);
  });

  it("Attack: bite +6 (1d8+4), grown attack dice, ×1.5 Str (sole natural attack, UMR)", () => {
    const bite = wolf!.attacks.find((a) => a.name === "Bite");
    // Str mod +3 × 1.5 = 4 (rounded down) — the wolf's only attack form.
    expect(bite).toMatchObject({ attack: 6, damageDice: "1d8", damageBonus: 4 });
  });

  it("HP max 39 (floor(4.5*6) + 2*6)", () => {
    expect(wolf!.hp.max).toBe(39);
    expect(wolf!.hp.current).toBe(39);
  });

  it("special abilities at level 7: Link, Share Spells, Evasion, Devotion (unlocked at 6th, cumulative) — not Ability Score Increase", () => {
    const names = wolf!.specialAbilities.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(["Link", "Share Spells", "Evasion", "Devotion"]));
    expect(names).not.toContain("Ability Score Increase");
  });

  it("shared Barkskin (+2 natural armor) raises AC and flat-footed but not touch", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "barkskin-1",
            name: "Barkskin",
            changes: [{ target: "nac", type: "enhancement", formula: "2" }],
          },
        ],
        animalCompanion: { sharedBuffIds: ["barkskin-1"] },
      },
    };
    const buffed = deriveCompanion(withBuff, rollData);
    expect(buffed!.ac.normal).toBe(19);
    expect(buffed!.ac.touch).toBe(12);
    expect(buffed!.ac.flatFooted).toBe(16);
  });

  it("a permanent +4 Reflex on the companion's build raises Ref 8 -> 12", () => {
    const granted = makeDoc({
      classes: [{ tag: "druid", level: 7 }],
      animalCompanion: {
        speciesId: "wolf",
        name: "Fang",
        source: ["nature-bond"],
        changes: [{ target: "ref", type: "untyped", formula: "4" }],
      },
    });
    expect(deriveCompanion(granted, rollData)!.saves.ref).toBe(12);
  });
});

describe("deriveCompanion (ranger-7 dog, effective level 4)", () => {
  const doc = makeDoc({
    classes: [{ tag: "ranger", level: 7 }],
    animalCompanion: { speciesId: "dog", name: "Rex", source: ["hunters-bond"] },
  });
  const rollData = buildRollData(doc, ref);
  const dog = deriveCompanion(doc, rollData);

  it("effective level = ranger level - 3 = 4", () => {
    expect(companionEffectiveLevel(doc)).toBe(4);
    expect(dog!.level).toBe(4);
  });

  it("HD 4, BAB +3", () => {
    expect(dog!.hd).toBe(4);
    expect(dog!.bab).toBe(3);
  });

  it("Saves: Fort +6, Ref +8, Will +2 (base HD-4 good/good/poor + ability mods)", () => {
    expect(dog!.saves.fort).toBe(6);
    expect(dog!.saves.ref).toBe(8);
    expect(dog!.saves.will).toBe(2);
  });

  it("grown to Medium: Str 15, Dex 18, Con 15", () => {
    expect(dog!.size).toBe("med");
    expect(dog!.abilities.str).toEqual({ score: 15, mod: 2 });
    expect(dog!.abilities.dex).toEqual({ score: 18, mod: 4 });
  });

  it("AC 17, touch 14, flat-footed 13", () => {
    expect(dog!.ac.normal).toBe(17);
    expect(dog!.ac.touch).toBe(14);
    expect(dog!.ac.flatFooted).toBe(13);
  });

  it("CMB +5, CMD 19", () => {
    expect(dog!.cmb).toBe(5);
    expect(dog!.cmd).toBe(19);
  });

  it("Attack: bite +5 (1d6+3) — Str-based, not Dex (Str mod +2, Dex mod +4, no Weapon Finesse), ×1.5 Str (sole natural attack, UMR)", () => {
    // bab(3) + strMod(2) + size(med, 0) = 5. Damage is Str(2) × 1.5 = 3 (rounded down) — the dog's only attack form.
    const bite = dog!.attacks.find((a) => a.name === "Bite");
    expect(bite).toMatchObject({ attack: 5, damageDice: "1d6", damageBonus: 3 });
  });

  it("HP max 26", () => {
    expect(dog!.hp.max).toBe(26);
  });
});

describe("deriveCompanion edge cases", () => {
  it("returns undefined with no build.animalCompanion", () => {
    const doc = makeDoc({ classes: [{ tag: "druid", level: 5 }] });
    const rollData = buildRollData(doc, ref);
    expect(deriveCompanion(doc, rollData)).toBeUndefined();
  });

  it("returns undefined for an unknown species id (soft fail, no crash)", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 5 }],
      animalCompanion: { speciesId: "owlbear", name: "Gronk", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    expect(deriveCompanion(doc, rollData)).toBeUndefined();
  });

  it("returns undefined when no source is chosen (Nature Bond spent on a domain instead)", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 5 }],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: [] },
    });
    const rollData = buildRollData(doc, ref);
    expect(deriveCompanion(doc, rollData)).toBeUndefined();
    expect(companionEffectiveLevel(doc)).toBe(0);
  });

  it("ranger below 4th level has no companion yet (effective level 0)", () => {
    const doc = makeDoc({
      classes: [{ tag: "ranger", level: 3 }],
      animalCompanion: { speciesId: "dog", name: "Rex", source: ["hunters-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    expect(deriveCompanion(doc, rollData)).toBeUndefined();
  });

  it("multiclass druid/ranger with both sources sums their contributions", () => {
    const doc = makeDoc({
      classes: [
        { tag: "druid", level: 2 },
        { tag: "ranger", level: 7 },
      ],
      animalCompanion: {
        speciesId: "wolf",
        name: "Fang",
        source: ["nature-bond", "hunters-bond"],
      },
    });
    // druid 2 + (ranger 7 - 3) = 2 + 4 = 6
    expect(companionEffectiveLevel(doc)).toBe(6);
  });

  it("ACG hunter's own Animal Companion feature (issue #65): effective level equals hunter level 1:1, no -3 offset", () => {
    const doc = makeDoc({
      classes: [{ tag: "hunter", level: 5 }],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: ["hunter-companion"] },
    });
    expect(companionEffectiveLevel(doc)).toBe(5);
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData);
    expect(wolf?.level).toBe(5);
  });

  it("a 1st-level hunter already has a companion (unlike a ranger, which needs 4th)", () => {
    const doc = makeDoc({
      classes: [{ tag: "hunter", level: 1 }],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: ["hunter-companion"] },
    });
    expect(companionEffectiveLevel(doc)).toBe(1);
  });

  it("cavalier's Mount (issue #68): effective level equals cavalier level 1:1, from 1st level", () => {
    const doc = makeDoc({
      classes: [{ tag: "cavalier", level: 3 }],
      animalCompanion: { speciesId: "horse", name: "Comet", source: ["cavalier-mount"] },
    });
    expect(companionEffectiveLevel(doc)).toBe(3);
    const rollData = buildRollData(doc, ref);
    const horse = deriveCompanion(doc, rollData);
    expect(horse?.level).toBe(3);
  });

  it("samurai's Mount (issue #68): effective level equals samurai level 1:1, from 1st level", () => {
    const doc = makeDoc({
      classes: [{ tag: "samurai", level: 1 }],
      animalCompanion: { speciesId: "horse", name: "Comet", source: ["samurai-mount"] },
    });
    expect(companionEffectiveLevel(doc)).toBe(1);
  });

  it("stacks with another source, per the Hunter's own vendored rules text", () => {
    const doc = makeDoc({
      classes: [
        { tag: "druid", level: 2 },
        { tag: "hunter", level: 3 },
      ],
      animalCompanion: {
        speciesId: "wolf",
        name: "Fang",
        source: ["nature-bond", "hunter-companion"],
      },
    });
    expect(companionEffectiveLevel(doc)).toBe(5);
  });

  it("Boon Companion adds +4 effective level, capped at total character level", () => {
    const doc = makeDoc({
      classes: [
        { tag: "druid", level: 1 },
        { tag: "fighter", level: 3 },
      ],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: ["nature-bond"] },
    });
    // base 1 + 4 = 5, but total character level is only 4 -> capped at 4.
    expect(companionEffectiveLevel(doc, true)).toBe(4);
    expect(companionEffectiveLevel(doc, false)).toBe(1);
  });

  it("Boon Companion does nothing without an existing companion source", () => {
    const doc = makeDoc({
      classes: [{ tag: "fighter", level: 10 }],
    });
    expect(companionEffectiveLevel(doc, true)).toBe(0);
  });

  it("player-assigned ability increase routes to the chosen ability instead of the Str default", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 4 }],
      animalCompanion: {
        speciesId: "wolf",
        name: "Fang",
        source: ["nature-bond"],
        abilityIncreases: ["dex"],
      },
    });
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData)!;
    // level 4 row: abilityAdj +1 to both Str/Dex; the single ASI slot goes to Dex.
    expect(wolf.abilities.str).toEqual({ score: 14, mod: 2 });
    expect(wolf.abilities.dex).toEqual({ score: 17, mod: 3 });
  });
});

describe("deriveCompanion skill-rank investment (issue #68)", () => {
  it("badger at druid-6: skill points = hd * max(1, 2+intMod); ranks clamp to hd; class-skill +3 kicks in at 1+ rank", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 6 }],
      animalCompanion: {
        speciesId: "badger",
        name: "Digger",
        source: ["nature-bond"],
        skillRanks: { per: 3, ste: 10 }, // ste over-invested past hd (6) — clamped, not blocked
      },
    });
    const rollData = buildRollData(doc, ref);
    const badger = deriveCompanion(doc, rollData)!;
    expect(badger.hd).toBe(6);
    expect(badger.abilities.int.mod).toBe(-4);
    expect(badger.skillPointsAvailable).toBe(6); // hd(6) * max(1, 2-4)
    expect(badger.skillPointsSpent).toBe(9); // 3 + clamp(10, 0, 6)

    const per = badger.skills.per!;
    expect(per.ranks).toBe(3);
    expect(per.total).toBe(7); // Wis mod(+1) + ranks(3) + class skill(+3)

    const ste = badger.skills.ste!;
    expect(ste.ranks).toBe(6); // clamped from 10 to hd
    expect(ste.total).toBe(13); // Dex mod(+4) + ranks(6) + class skill(+3) + size(0, Medium)
  });

  it("no skillRanks entry: unchanged pure ability-mod/racial/size total (0 ranks, no class-skill bonus)", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 6 }],
      animalCompanion: { speciesId: "badger", name: "Digger", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    const badger = deriveCompanion(doc, rollData)!;
    expect(badger.skills.per!.ranks).toBe(0);
    expect(badger.skills.per!.total).toBe(1); // Wis mod(+1) only
    expect(badger.skillPointsSpent).toBe(0);
  });
});

describe("deriveCompanion own active conditions (issue #68)", () => {
  // druid-1 wolf, ungrown (size stays "med"): bab +1, Str 13 (mod +1), Dex 15
  // (mod +2), attack = bab(1) + strMod(1) + size(0) = 2 (Str-based, not the
  // higher Dex mod), damage 1d6+1, saves fort 5/ref 5/will 1, AC 13/touch 12/
  // flat-footed 11, CMB 2/CMD 14, per total 1, ste total 2 — hand-verified
  // baseline for the deltas below.
  function wolf1(companionConditions?: string[]): CharacterDoc {
    return makeDoc({
      classes: [{ tag: "druid", level: 1 }],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: ["nature-bond"] },
      companionConditions,
    });
  }

  it("shaken (-2 attack, -2 all saves, -2 skills — global 'skills' target, issue #68)", () => {
    const doc = wolf1(["shaken"]);
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData)!;
    // baseline attack 2 (see wolf1's comment above) - 2 (shaken) = 0.
    expect(wolf.attacks[0]).toMatchObject({ attack: 0 });
    expect(wolf.saves).toEqual({ fort: 3, ref: 3, will: -1 });
    expect(wolf.skills.per!.total).toBe(-1);
    expect(wolf.skills.ste!.total).toBe(0);
  });

  it("entangled (-2 attack, -4 Dex) cascades Dex into AC/CMD, on top of its own attack penalty", () => {
    const doc = wolf1(["entangled"]);
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData)!;
    expect(wolf.attacks[0]).toMatchObject({ attack: 0 });
    expect(wolf.ac.normal).toBe(11);
    expect(wolf.ac.touch).toBe(10);
    expect(wolf.cmd).toBe(12); // Dex contributes to CMD; CMB (Str-based) is unaffected
    expect(wolf.cmb).toBe(2);
  });

  it("sickened's 'wdamage' target folds into the same damage bucket as natural-attack damage (issue #68)", () => {
    const doc = wolf1(["sickened"]);
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData)!;
    expect(wolf.attacks[0]).toMatchObject({ damageBonus: -1 }); // base +1, wdamage -2
    expect(wolf.skills.per!.total).toBe(-1); // sickened's global "skills" -2
  });

  it("no conditions: unaffected baseline", () => {
    const doc = wolf1();
    const rollData = buildRollData(doc, ref);
    const wolf = deriveCompanion(doc, rollData)!;
    expect(wolf.attacks[0]).toMatchObject({ attack: 2, damageBonus: 1 });
    expect(wolf.saves).toEqual({ fort: 5, ref: 5, will: 1 });
  });

  it("2 Str damage (CRB p. 555: -1 Str mod) lowers attack, damage and CMB, not AC", () => {
    const base = wolf1();
    const doc = { ...base, live: { ...base.live, animalCompanion: { abilityDamage: { str: 2 } } } };
    const wolf = deriveCompanion(doc, buildRollData(doc, ref))!;
    expect(wolf.attacks[0]).toMatchObject({ attack: 1, damageBonus: 0 });
    expect(wolf.cmb).toBe(1);
    expect(wolf.ac.normal).toBe(13);
  });
});

describe("deriveCompanion primary/secondary natural attacks (issue #68)", () => {
  it("horse (2 hooves, one KIND but two ATTACKS): stays SECONDARY, −5 attack and half Str damage — matches the Bestiary's own '2 hooves −3'", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 1 }],
      animalCompanion: { speciesId: "horse", name: "Silver", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    const horse = deriveCompanion(doc, rollData)!;
    // HD 2, BAB +1; Str 16 (mod +3); size Large (−1 attack); bab 1 + str 3 − 1 = 3, then secondary −5 = −2.
    expect(horse.bab).toBe(1);
    expect(horse.abilities.str.mod).toBe(3);
    const hoof = horse.attacks.find((a) => a.name === "Hoof")!;
    // Damage: half of Str mod 3, rounded down = 1.
    expect(hoof).toMatchObject({ attackType: "secondary", attack: -2, damageBonus: 1 });
  });

  it("badger (Bite + 2 Claws): both primary-type kinds stay primary at full bonus, Str-based (badger's Dex mod +4 is higher but unused without Weapon Finesse)", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 6 }],
      animalCompanion: { speciesId: "badger", name: "Digger", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    const badger = deriveCompanion(doc, rollData)!;
    expect(badger.bab).toBe(4);
    expect(badger.abilities.str.mod).toBe(1);
    // bab(4) + strMod(1) + size(med, 0) = 5 (was 8 under the old max(str,dex) rule).
    const bite = badger.attacks.find((a) => a.name === "Bite")!;
    const claw = badger.attacks.find((a) => a.name === "Claw")!;
    expect(bite).toMatchObject({ attackType: "primary", attack: 5, damageBonus: 1 });
    expect(claw).toMatchObject({ attackType: "primary", attack: 5, damageBonus: 1 });
  });

  it("crocodile (Bite + Tail slap) below Multiattack: tail slap secondary at −5/half Str", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 6 }],
      animalCompanion: { speciesId: "crocodile", name: "Snapper", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    const croc = deriveCompanion(doc, rollData)!;
    // HD 6 → BAB +4; Str 15+2 adj+1 default ASI=18 (+4), Dex 14+2=16 (+3); Medium after growth (+0).
    expect(croc.bab).toBe(4);
    expect(croc.abilities.str.mod).toBe(4);
    expect(croc.specialAbilities.map((a) => a.name)).not.toContain("Multiattack");
    const bite = croc.attacks.find((a) => a.name === "Bite")!;
    const tailSlap = croc.attacks.find((a) => a.name === "Tail slap")!;
    expect(bite).toMatchObject({ attackType: "primary", attack: 8, damageBonus: 4 });
    // secondary: −5 attack penalty, half Str (floor(4/2) = 2).
    expect(tailSlap).toMatchObject({ attackType: "secondary", attack: 3, damageBonus: 2 });
  });

  it("crocodile at 9th (Multiattack unlocked): tail slap's secondary penalty softens from −5 to −2", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 9 }],
      animalCompanion: { speciesId: "crocodile", name: "Snapper", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    const croc = deriveCompanion(doc, rollData)!;
    // HD 8 → BAB +6; Str 15+3 adj+2 default ASIs=20 (+5), Dex 14+3=17 (+3); Medium (+0).
    expect(croc.bab).toBe(6);
    expect(croc.abilities.str.mod).toBe(5);
    expect(croc.specialAbilities.map((a) => a.name)).toContain("Multiattack");
    const bite = croc.attacks.find((a) => a.name === "Bite")!;
    const tailSlap = croc.attacks.find((a) => a.name === "Tail slap")!;
    expect(bite).toMatchObject({ attackType: "primary", attack: 11, damageBonus: 5 });
    // secondary: −2 attack penalty (Multiattack), half Str (floor(5/2) = 2).
    expect(tailSlap).toMatchObject({ attackType: "secondary", attack: 9, damageBonus: 2 });
  });
});

describe("deriveCompanion Weapon Finesse (attack roll only, never damage)", () => {
  it("druid-1 wolf: bite is Str-based (+2) by default; Weapon Finesse switches the attack roll to Dex (+3), damage unchanged", () => {
    const doc = makeDoc({
      classes: [{ tag: "druid", level: 1 }],
      animalCompanion: { speciesId: "wolf", name: "Fang", source: ["nature-bond"] },
    });
    const rollData = buildRollData(doc, ref);
    // HD 2, BAB +1; Str 13 (mod +1), Dex 15 (mod +2); Medium (size mod 0).
    const withoutFinesse = deriveCompanion(doc, rollData, false, false)!;
    // bab(1) + strMod(1) + size(0) = 2.
    expect(withoutFinesse.attacks[0]).toMatchObject({ attack: 2, damageBonus: 1 });

    const withFinesse = deriveCompanion(doc, rollData, false, true)!;
    // bab(1) + dexMod(2) + size(0) = 3; damage still Str-based (strMod 1).
    expect(withFinesse.attacks[0]).toMatchObject({ attack: 3, damageBonus: 1 });
  });
});
