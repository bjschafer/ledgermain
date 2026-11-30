import { describe, expect, it } from "bun:test";

import type { CharacterDoc, PrecisionRider } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute } from "../src/index.js";

/**
 * Precision riders on weapon and natural attack lines. Expected dice come from
 * the published class tables: rogue (CRB p. 68) and ninja (UC) 1d6 at 1st and
 * +1d6 every other level; slayer (ACG) 1d6 at 3rd, +1d6 every 3 levels;
 * arcane trickster (CRB) +1d6 at 2nd and every other level to +5d6; stalker
 * vigilante hidden strike (UI) 1d8, +1d8 at 3rd and every 2 levels.
 */
const ref = loadRefData();

const HUMAN = Object.entries(ref.races).find(([, r]) => r.name === "Human")![0];

function archetypeId(name: string, classTag: string): string {
  const entry = Object.values(ref.archetypes).find(
    (a) => a.name === name && a.classTag === classTag,
  );
  if (!entry) throw new Error(`archetype not found: ${name}`);
  return entry.id;
}

type Weapon = NonNullable<CharacterDoc["build"]["weapons"]>[number];

const DAGGER: Weapon = {
  name: "Dagger",
  attackAbility: "str",
  category: "melee",
  damageDice: "1d4",
};
const LONGSWORD: Weapon = {
  name: "Longsword",
  attackAbility: "str",
  category: "melee",
  damageDice: "1d8",
};
const SHORTBOW: Weapon = {
  name: "Shortbow",
  attackAbility: "dex",
  category: "ranged",
  damageDice: "1d6",
  weaponGroups: ["bows"],
};
const PISTOL: Weapon = {
  name: "Pistol",
  attackAbility: "dex",
  category: "ranged",
  damageDice: "1d8",
  misfire: 1,
  firearmEra: "early",
  rangeIncrement: 20,
};

function makeDoc(
  classes: { tag: string; level: number }[],
  weapons: Weapon[] = [DAGGER],
  archetypes: string[] = [],
  build: Partial<CharacterDoc["build"]> = {},
): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: HUMAN, classes },
    abilities: { str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
    build: {
      feats: [],
      skillRanks: {},
      archetypes,
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      weapons,
      ...build,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

function riders(doc: CharacterDoc, weapon = "Dagger"): Record<string, PrecisionRider> | undefined {
  const line = compute(doc, ref).attacks.find((a) => a.name === weapon);
  if (!line?.precision) return undefined;
  return Object.fromEntries(line.precision.map((r) => [r.kind, r]));
}

describe("rogue sneak attack dice by level (CRB p. 68)", () => {
  it.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [5, 3],
    [10, 5],
    [19, 10],
    [20, 10],
  ])("rogue %i has %id6", (level, dice) => {
    const sneak = riders(makeDoc([{ tag: "rogue", level }]))?.sneakAttack;
    expect(sneak?.diceLabel).toBe(`${dice}d6`);
    expect(sneak?.sources).toEqual([{ source: `Rogue ${level}`, dice }]);
  });

  it("a rogue 5 dagger line carries the trigger and rule reminders, and no damage bonus", () => {
    const doc = makeDoc([{ tag: "rogue", level: 5 }]);
    const line = compute(doc, ref).attacks[0]!;
    const sneak = line.precision![0]!;
    expect(sneak.label).toBe("Sneak attack");
    expect(sneak.trigger).toBe("flanking or denied Dex");
    expect(sneak.notes.join(" ")).toContain("not multiplied on a critical hit");
    expect(sneak.notes.join(" ")).toContain("concealment");
    // +2 Str (14) only: sneak attack dice never fold into a static number.
    expect(line.damageBonus.total).toBe(2);
  });

  it("a character with no precision source carries no riders", () => {
    expect(riders(makeDoc([{ tag: "fighter", level: 5 }]))).toBeUndefined();
  });
});

describe("ranged lines", () => {
  it("name the 30 ft limit and drop flanking, which a ranged attack can't do", () => {
    const doc = makeDoc([{ tag: "rogue", level: 5 }], [DAGGER, SHORTBOW]);
    expect(riders(doc, "Shortbow")?.sneakAttack?.trigger).toBe("denied Dex, within 30 ft");
    expect(riders(doc, "Shortbow")?.sneakAttack?.notes.join(" ")).toContain("within 30 feet");
    expect(riders(doc, "Dagger")?.sneakAttack?.trigger).toBe("flanking or denied Dex");
  });
});

describe("stacking across classes", () => {
  it("rogue 4 + arcane trickster 6 stack into one 5d6 chip with both sources (CRB: stacks)", () => {
    const sneak = riders(
      makeDoc([
        { tag: "rogue", level: 4 },
        { tag: "arcaneTrickster", level: 6 },
      ]),
    )?.sneakAttack;
    expect(sneak?.diceLabel).toBe("5d6");
    expect(sneak?.sources).toEqual([
      { source: "Rogue 4", dice: 2 },
      { source: "Arcane Trickster 6", dice: 3 },
    ]);
  });

  it("the class feature summary shows the stacked total", () => {
    const sheet = compute(
      makeDoc([
        { tag: "rogue", level: 4 },
        { tag: "arcaneTrickster", level: 6 },
      ]),
      ref,
    );
    const feature = sheet.classFeatures.find(
      (f) => f.classTag === "rogue" && f.name === "Sneak Attack",
    );
    expect(feature?.detail).toBe("2d6 (5d6 total)");
  });

  it("a different kind stays a separate chip (hidden strike is d8)", () => {
    const stalker = makeDoc([{ tag: "vigilante", level: 5 }], [DAGGER], [], {
      vigilanteSpecialization: "stalker",
    });
    const kinds = riders(stalker);
    expect(kinds?.hiddenStrike?.diceLabel).toBe("3d8");
    expect(kinds?.sneakAttack).toBeUndefined();
    const avenger = makeDoc([{ tag: "vigilante", level: 5 }], [DAGGER], [], {
      vigilanteSpecialization: "avenger",
    });
    expect(riders(avenger)).toBeUndefined();
  });
});

describe("weapon-scoped sources", () => {
  const doc = makeDoc(
    [
      { tag: "gunslinger", level: 8 },
      { tag: "rogue", level: 3 },
    ],
    [LONGSWORD, PISTOL, SHORTBOW],
    [archetypeId("Bushwhacker", "gunslinger")],
  );

  it("Bushwhacker's Sneak Shot (1d6 per 4 levels) joins sneak attack on the firearm only", () => {
    const pistol = riders(doc, "Pistol")?.sneakAttack;
    expect(pistol?.diceLabel).toBe("4d6");
    expect(pistol?.sources).toEqual([
      { source: "Rogue 3", dice: 2 },
      { source: "Gunslinger 8 (Bushwhacker)", dice: 2, scope: "firearms only" },
    ]);
  });

  it("is absent from a longsword and a bow", () => {
    expect(riders(doc, "Longsword")?.sneakAttack?.diceLabel).toBe("2d6");
    expect(riders(doc, "Shortbow")?.sneakAttack?.diceLabel).toBe("2d6");
    const nonRogue = makeDoc(
      [{ tag: "gunslinger", level: 8 }],
      [LONGSWORD, PISTOL],
      [archetypeId("Bushwhacker", "gunslinger")],
    );
    expect(riders(nonRogue, "Longsword")).toBeUndefined();
    expect(riders(nonRogue, "Pistol")?.sneakAttack?.diceLabel).toBe("2d6");
  });

  it("Gulch Gunner's Belly Shot (1d6 at 9th) is its own chip on firearms only", () => {
    const gulch = makeDoc(
      [{ tag: "gunslinger", level: 13 }],
      [LONGSWORD, PISTOL],
      [archetypeId("Gulch Gunner", "gunslinger")],
    );
    expect(riders(gulch, "Pistol")?.bellyShot?.diceLabel).toBe("2d6");
    expect(riders(gulch, "Longsword")).toBeUndefined();
  });

  it("a ranged-only source (Woodland Sniper) replaces the base sneak attack and skips melee", () => {
    const sniper = makeDoc(
      [{ tag: "slayer", level: 6 }],
      [DAGGER, SHORTBOW],
      [archetypeId("Woodland Sniper", "slayer")],
    );
    expect(riders(sniper, "Shortbow")?.sneakAttack?.diceLabel).toBe("2d6");
    expect(riders(sniper, "Dagger")).toBeUndefined();
  });
});

describe("archetype grants", () => {
  it("Sanctified Slayer (inquisitor 7) gains 2d6: 1d6 at 4th, +1d6 every 3 levels", () => {
    const sneak = riders(
      makeDoc(
        [{ tag: "inquisitor", level: 7 }],
        [DAGGER],
        [archetypeId("Sanctified Slayer", "inquisitor")],
      ),
    )?.sneakAttack;
    expect(sneak?.diceLabel).toBe("2d6");
    expect(sneak?.sources[0]?.source).toBe("Inquisitor 7 (Sanctified Slayer)");
  });

  it("Studied Strike (investigator 8) is melee only, 3d6; Holomog slows it to 2d6 without doubling", () => {
    const base = makeDoc([{ tag: "investigator", level: 8 }], [DAGGER, SHORTBOW]);
    expect(riders(base, "Dagger")?.studiedStrike?.diceLabel).toBe("3d6");
    expect(riders(base, "Shortbow")).toBeUndefined();
    const holomog = makeDoc(
      [{ tag: "investigator", level: 8 }],
      [DAGGER],
      [archetypeId("Holomog Demolitionist", "investigator")],
    );
    expect(riders(holomog)?.studiedStrike?.diceLabel).toBe("2d6");
  });
});

describe("natural attacks", () => {
  it("carry sneak attack too (shifter claws under rogue levels)", () => {
    const doc = makeDoc(
      [
        { tag: "shifter", level: 1 },
        { tag: "rogue", level: 3 },
      ],
      [],
    );
    const lines = compute(doc, ref).naturalAttacks ?? [];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.precision?.[0]?.diceLabel).toBe("2d6");
    }
  });
});
