import { describe, expect, it } from "bun:test";

import type { CharacterDoc, FamiliarBuild } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  buildRollData,
  compute,
  deriveFamiliar,
  familiarArchetypeBlock,
  type DerivedFamiliar,
} from "../src/index.js";

/**
 * Hand-computed familiar-archetype fixtures (Ultimate Wilderness pp. 210-213,
 * Plane-Hopper's Handbook p. 26). The master is a wizard with max HP pinned
 * to 25, as in `familiar.test.ts`: wizard 4 gives BAB +2 and base saves
 * 1/1/4; wizard 11 gives BAB +5. The cat is Str 3, Dex 15, Con 8, Wis 12,
 * Cha 7, Tiny, no natural armor of its own.
 */
const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function makeDoc(familiar: FamiliarBuild, level = 4): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Master",
      race: raceId("Human"),
      classes: [{ tag: "wizard", level }],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 20, wis: 12, cha: 10 },
    build: {
      feats: [],
      skillRanks: { ste: 1, per: 3, sen: 2, spl: 4, acr: 1, lin: 1 },
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      settings: { statOverrides: { "hp.max": 25 } },
      familiar,
    },
    live: {
      hp: { current: 25, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  } as CharacterDoc;
}

function derive(doc: CharacterDoc): DerivedFamiliar {
  const sheet = compute(doc, ref);
  const familiar = deriveFamiliar(
    doc,
    {
      maxHp: sheet.hp.max,
      bab: sheet.bab,
      baseSaves: {
        fort: sheet.saves.fort.components.find((c) => c.type === "base")?.value ?? 0,
        ref: sheet.saves.ref.components.find((c) => c.type === "base")?.value ?? 0,
        will: sheet.saves.will.components.find((c) => c.type === "base")?.value ?? 0,
      },
    },
    buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab),
  );
  if (!familiar) throw new Error("no familiar derived");
  return familiar;
}

const abilityNames = (f: DerivedFamiliar) => f.specialAbilities.map((a) => a.name);

describe("sage (cat, master level 4)", () => {
  const doc = makeDoc({
    speciesId: "cat",
    name: "Mortlach",
    archetypes: [{ id: "sage" }],
    skillRanks: { kar: 2 },
  });
  const familiar = derive(doc);

  it("Int is 5 + master level = 9", () => {
    expect(familiar.abilities.int.score).toBe(9);
  });

  it("natural armor reads as if master level 2: +1, so AC 15 (10 +2 Dex +2 size +1 natural)", () => {
    expect(familiar.naturalArmor).toBe(1);
    expect(familiar.ac.normal).toBe(15);
  });

  it("Knowledge (arcana) +6: 2 own ranks, -1 Int, +3 class skill, +2 Sage's Knowledge", () => {
    expect(familiar.skills.kar!.total).toBe(6);
  });

  it("Stealth +14: the master's rank no longer counts (+2 Dex, +8 size, +4 racial)", () => {
    expect(familiar.skills.ste!.total).toBe(14);
  });

  it("takes Alertness away from the master", () => {
    expect(familiar.grantsMasterAlertness).toBe(false);
    expect(abilityNames(familiar)).not.toContain("Alertness");
    const withSage = compute(doc, ref);
    const plain = compute(makeDoc({ speciesId: "cat", name: "Mortlach" }), ref);
    expect(withSage.skills.per!.total).toBe(plain.skills.per!.total - 2);
  });
});

describe("egotist (cat, master level 4)", () => {
  const doc = makeDoc({ speciesId: "cat", name: "Mortlach", archetypes: [{ id: "egotist" }] });
  const familiar = derive(doc);
  const master = compute(doc, ref);
  const plain = compute(makeDoc({ speciesId: "cat", name: "Mortlach" }), ref);

  it("keeps the cat's +3 Stealth: 18 + 3 = 21", () => {
    expect(familiar.skills.ste!.total).toBe(21);
  });

  it("has Alertness itself: Perception 3 ranks +1 Wis +3 class +2 = 9", () => {
    expect(familiar.skills.per!.total).toBe(9);
  });

  it("the master loses both the +3 Stealth and Alertness", () => {
    expect(master.skills.ste!.total).toBe(plain.skills.ste!.total - 3);
    expect(master.skills.per!.total).toBe(plain.skills.per!.total - 2);
  });

  it("gains speak with master at 3rd level", () => {
    expect(abilityNames(familiar)).toContain("Speak with Master");
  });
});

describe("mauler (cat, master level 11)", () => {
  const familiar = derive(
    makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "mauler" }] }, 11),
  );

  it("Str 3 + 5 (3rd, 5th, 7th, 9th, 11th) = 8; Int stays 6", () => {
    expect(familiar.abilities.str.score).toBe(8);
    expect(familiar.abilities.int.score).toBe(6);
  });

  it("DR 5/magic replaces spell resistance", () => {
    expect(familiar.defenses?.dr).toBe("5/magic");
    expect(familiar.spellResistance).toBeUndefined();
    expect(abilityNames(familiar)).not.toContain("Spell Resistance");
    expect(abilityNames(familiar)).not.toContain("Speak with Master");
  });
});

describe("protector (cat, master level 11)", () => {
  it("Able Defender: HP equal to the master's 25", () => {
    const familiar = derive(
      makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "protector" }] }, 11),
    );
    expect(familiar.hp.max).toBe(25);
  });
});

describe("figment (cat, master level 4)", () => {
  it("Recurring Dream: HP is a quarter of the master's, 6", () => {
    const familiar = derive(
      makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "figment" }] }),
    );
    expect(familiar.hp.max).toBe(6);
  });
});

describe("elemental familiar", () => {
  it("earth: level-4 natural armor +2 rises by half to +3, AC 17", () => {
    const familiar = derive(
      makeDoc({
        speciesId: "cat",
        name: "Tom",
        archetypes: [{ id: "elemental-familiar", choices: { element: "earth" } }],
      }),
    );
    expect(familiar.naturalArmor).toBe(3);
    expect(familiar.ac.normal).toBe(17);
    expect(familiar.languages).toContain("Terran");
  });

  it("fire at master level 9: fire spit 3d4, ranged touch at BAB 4 +2 Dex +2 size = +8", () => {
    const familiar = derive(
      makeDoc(
        {
          speciesId: "raven",
          name: "Ash",
          archetypes: [{ id: "elemental-familiar", choices: { element: "fire" } }],
        },
        9,
      ),
    );
    expect(familiar.attacks.find((a) => a.name === "Fire spit")).toMatchObject({
      attack: 8,
      damageDice: "3d4",
      damageBonus: 0,
    });
  });

  it("water: a cat gains a 20 ft. swim speed, and Swim uses Dex with the +8 racial bonus", () => {
    const familiar = derive(
      makeDoc({
        speciesId: "cat",
        name: "Tom",
        archetypes: [{ id: "elemental-familiar", choices: { element: "water" } }],
      }),
    );
    expect(familiar.speeds.swim).toBe(20);
    expect(familiar.skills.swm!.ability).toBe("dex");
    // +2 Dex, +8 racial, no ranks.
    expect(familiar.skills.swm!.total).toBe(10);
  });
});

describe("prankster (cat, master level 4)", () => {
  const familiar = derive(
    makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "prankster" }] }),
  );

  it("casts ghost sound, mage hand, and prestidigitation at will at caster level 4", () => {
    expect(familiar.slas?.map((s) => [s.name, s.frequency, s.cl])).toEqual([
      ["ghost sound", "atWill", 4],
      ["mage hand", "atWill", 4],
      ["prestidigitation", "atWill", 4],
    ]);
  });

  it("Glib Comedy: Perform (comedy) +0 (-2 Cha, +2 competence)", () => {
    expect(familiar.skills["prf.comedy"]!.total).toBe(0);
  });
});

describe("familiarArchetypeBlock", () => {
  it("two archetypes that both change Alertness can't combine", () => {
    const doc = makeDoc({ speciesId: "raven", name: "Ash", archetypes: [{ id: "sage" }] });
    expect(familiarArchetypeBlock(doc, "ambassador", false)).toContain("Alertness");
  });

  it("archetypes touching different abilities combine", () => {
    const doc = makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "sage" }] });
    expect(familiarArchetypeBlock(doc, "elemental-familiar", false)).toBeUndefined();
  });

  it("an ambassador must be able to speak: a raven can, a cat can't", () => {
    expect(
      familiarArchetypeBlock(makeDoc({ speciesId: "cat", name: "Tom" }), "ambassador", false),
    ).toBeDefined();
    expect(
      familiarArchetypeBlock(makeDoc({ speciesId: "raven", name: "Ash" }), "ambassador", false),
    ).toBeUndefined();
  });

  it("a school familiar can't share the familiar with another archetype", () => {
    const doc = makeDoc({ speciesId: "cat", name: "Tom", archetypes: [{ id: "valet" }] });
    doc.build.wizardSchool = "evo";
    expect(familiarArchetypeBlock(doc, "school-familiar", false)).toContain("School Familiar");
  });
});
