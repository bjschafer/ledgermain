/**
 * Hand-computed fixtures for Flurry of Blows, checked against the published
 * flurry columns of both monk tables (PF1 CRB, Pathfinder Unchained).
 *
 * Chained monk (medium BAB, flurry at monk-level-as-BAB, flat -2):
 *   L1  -1/-1                       L11 +9/+9/+4/+4/-1
 *   L6  +4/+4/-1                    L15 +13/+13/+8/+8/+3/+3
 *   L8  +6/+6/+1/+1                 L20 +18/+18/+13/+13/+8/+8/+3
 *
 * Unchained monk (full BAB, extra attacks at the highest bonus, no penalty):
 *   L1  +1/+1                       L11 +11/+11/+11/+6/+1
 *   L8  +8/+8/+3                    L20 +20/+20/+20/+15/+10/+5
 */

import { describe, expect, it } from "bun:test";

import type { CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  UNARMED_STRIKE_GROUP,
  compute,
  flurryClass,
  flurryMode,
  flurrySequence,
  isFlurryNaturalAttack,
  isFlurryWeapon,
} from "../src/index.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

/** The bare flurry column: a weapon whose only attack bonus is the character's BAB. */
function column(style: "chained" | "unchained", level: number): number[] {
  const bab = style === "chained" ? Math.floor((level * 3) / 4) : level;
  const mode = flurryMode({ style, level, bab, flurryBab: style === "chained" ? level : bab })!;
  return flurrySequence(mode, bab);
}

describe("flurrySequence — the printed chained-monk flurry column", () => {
  const cases: [number, number[]][] = [
    [1, [-1, -1]],
    [6, [4, 4, -1]],
    [8, [6, 6, 1, 1]],
    [11, [9, 9, 4, 4, -1]],
    [15, [13, 13, 8, 8, 3, 3]],
    [20, [18, 18, 13, 13, 8, 8, 3]],
  ];
  for (const [level, expected] of cases) {
    it(`monk ${level}: ${expected.join("/")}`, () => {
      expect(column("chained", level)).toEqual(expected);
    });
  }
});

describe("flurrySequence — the printed unchained-monk flurry column", () => {
  const cases: [number, number[]][] = [
    [1, [1, 1]],
    [6, [6, 6, 1]],
    [8, [8, 8, 3]],
    [11, [11, 11, 11, 6, 1]],
    [16, [16, 16, 16, 11, 6, 1]],
    [20, [20, 20, 20, 15, 10, 5]],
  ];
  for (const [level, expected] of cases) {
    it(`monk (unchained) ${level}: ${expected.join("/")}`, () => {
      expect(column("unchained", level)).toEqual(expected);
    });
  }
});

describe("flurryMode", () => {
  it("no monk levels, no flurry", () => {
    expect(flurryClass([{ tag: "fighter", level: 20 }], {})).toBeUndefined();
  });

  it("an archetype that replaces flurry of blows leaves none", () => {
    // Tetori, Graceful Grappler: "This ability replaces flurry of blows."
    expect(
      flurryClass([{ tag: "monk", level: 5 }], { archetypes: ["monk:tetori"] }),
    ).toBeUndefined();
  });

  it("another class's archetype doesn't touch the monk's flurry", () => {
    const source = flurryClass(
      [
        { tag: "monk", level: 5 },
        { tag: "fighter", level: 1 },
      ],
      { archetypes: ["fighter:archer"] },
    );
    expect(source?.tag).toBe("monk");
  });

  it("a Champion of Irori's levels stack with monk levels for flurry", () => {
    const source = flurryClass(
      [
        { tag: "monk", level: 10 },
        { tag: "championOfIrori", level: 5 },
      ],
      {},
    );
    expect(source?.level).toBe(15);
  });

  it("a Champion of Irori's levels don't stack with a sacred fist's flurry", () => {
    const source = flurryClass(
      [
        { tag: "warpriest", level: 6 },
        { tag: "championOfIrori", level: 3 },
      ],
      { archetypes: ["warpriest:sacred-fist"] },
    );
    expect(source?.level).toBe(6);
  });

  it("a Student of Perfection's levels stack with any flurry already held", () => {
    const source = flurryClass(
      [
        { tag: "warpriest", level: 6 },
        { tag: "studentOfPerfection", level: 3 },
      ],
      { archetypes: ["warpriest:sacred-fist"] },
    );
    expect(source?.level).toBe(9);
    expect(flurryClass([{ tag: "studentOfPerfection", level: 3 }], {})).toBeUndefined();
  });

  it("Flurrying Arm caps a Jistkan artificer at one extra attack", () => {
    const mode = flurryMode({
      style: "chained",
      level: 15,
      bab: 11,
      flurryBab: 15,
      maxExtraAttacks: 1,
    })!;
    expect(mode.extraAttacks).toBe(1);
  });

  it("the chained monk's substitution is a delta off her true BAB", () => {
    // Monk 8: true BAB 6, flurry BAB 8 -> +2, and the flat -2 on every attack.
    const mode = flurryMode({ style: "chained", level: 8, bab: 6, flurryBab: 8 })!;
    expect(mode.babDelta).toBe(2);
    expect(mode.penalty).toBe(-2);
    expect(mode.extraAttacks).toBe(2);
  });

  it("the unchained monk substitutes nothing and takes no penalty", () => {
    const mode = flurryMode({ style: "unchained", level: 11, bab: 11, flurryBab: 11 })!;
    expect(mode.babDelta).toBe(0);
    expect(mode.penalty).toBe(0);
    expect(mode.extraAttacks).toBe(2);
  });

  it("the extra attacks arrive at 1st/8th/15th chained, 1st/11th unchained", () => {
    const chained = (level: number) =>
      flurryMode({ style: "chained", level, bab: 0, flurryBab: level })!.extraAttacks;
    expect([chained(7), chained(8), chained(14), chained(15)]).toEqual([1, 2, 2, 3]);
    const unchained = (level: number) =>
      flurryMode({ style: "unchained", level, bab: level, flurryBab: level })!.extraAttacks;
    expect([unchained(10), unchained(11)]).toEqual([1, 2]);
  });
});

describe("isFlurryWeapon", () => {
  const monk = flurryClass([{ tag: "monk", level: 1 }], {})!.weapons;
  const weaponsOf = (archetype: string) =>
    flurryClass([{ tag: "monk", level: 1 }], { archetypes: [archetype] })!.weapons;

  it("a monk flurries with an unarmed strike or a monk-group weapon, not a longsword", () => {
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, monk)).toBe(true);
    expect(isFlurryWeapon({ group: "sai", weaponGroups: ["monk"] }, monk)).toBe(true);
    expect(isFlurryWeapon({ group: "longsword", weaponGroups: ["bladesHeavy"] }, monk)).toBe(false);
  });

  it("a zen archer flurries with a bow and nothing else (Ultimate Combat)", () => {
    const zen = weaponsOf("monk:zen-archer");
    expect(
      isFlurryWeapon({ group: "longbow", weaponGroups: ["bows"], category: "ranged" }, zen),
    ).toBe(true);
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, zen)).toBe(false);
    expect(isFlurryWeapon({ group: "sai", weaponGroups: ["monk"] }, zen)).toBe(false);
  });

  it("a far strike monk flurries only with a weapon he throws", () => {
    const farStrike = weaponsOf("monk:far-strike-monk");
    const dagger = { group: "dagger", weaponGroups: ["bladesLight", "thrown"] };
    expect(isFlurryWeapon({ ...dagger, category: "ranged" }, farStrike)).toBe(true);
    expect(isFlurryWeapon({ ...dagger, category: "melee" }, farStrike)).toBe(false);
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, farStrike)).toBe(false);
  });

  it("a hellcat adds the light mace to the monk's list, however it was typed", () => {
    const hellcat = weaponsOf("monk:hellcat");
    expect(isFlurryWeapon({ group: "light-mace", weaponGroups: ["hammers"] }, hellcat)).toBe(true);
    expect(isFlurryWeapon({ group: "Light Mace" }, hellcat)).toBe(true);
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, hellcat)).toBe(true);
  });

  it("a monk of the empty hand can't flurry with monk weapons", () => {
    const emptyHand = weaponsOf("monk:monk-of-the-empty-hand");
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, emptyHand)).toBe(true);
    expect(isFlurryWeapon({ group: "sai", weaponGroups: ["monk"] }, emptyHand)).toBe(false);
  });

  it("a monk of the empty hand flurries with an entry marked improvised", () => {
    const emptyHand = weaponsOf("monk:monk-of-the-empty-hand");
    expect(isFlurryWeapon({ group: "club", improvised: true }, emptyHand)).toBe(true);
    expect(isFlurryWeapon({ group: "club", improvised: true }, monk)).toBe(false);
  });

  it("only a menhir guardian's claws count among natural attacks", () => {
    expect(isFlurryNaturalAttack("Claw", weaponsOf("monk:menhir-guardian"))).toBe(true);
    expect(isFlurryNaturalAttack("Bite", weaponsOf("monk:menhir-guardian"))).toBe(false);
    expect(isFlurryNaturalAttack("Claw", monk)).toBe(false);
  });

  it("a sohei adds the groups he has weapon training in, once each pick arrives", () => {
    const sohei = (level: number) =>
      flurryClass([{ tag: "monk", level }], {
        archetypes: ["monk:sohei"],
        soheiWeaponTrainingGroups: ["polearms", "bows"],
      })!.weapons;
    const glaive = { group: "glaive", weaponGroups: ["polearms"] };
    const longbow = { group: "longbow", weaponGroups: ["bows"], category: "ranged" as const };
    expect(isFlurryWeapon(glaive, sohei(5))).toBe(false);
    expect(isFlurryWeapon(glaive, sohei(6))).toBe(true);
    expect(isFlurryWeapon(longbow, sohei(11))).toBe(false);
    expect(isFlurryWeapon(longbow, sohei(12))).toBe(true);
    expect(isFlurryWeapon({ group: UNARMED_STRIKE_GROUP }, sohei(12))).toBe(true);
  });
});

/* ------------------------------------------------- through compute() ----- */

function makeDoc(
  classes: CharacterDoc["identity"]["classes"],
  weapons: NonNullable<CharacterDoc["build"]["weapons"]>,
  archetypes: string[] = [],
  extra: Partial<CharacterDoc["build"]> = {},
): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: raceId("Human"), classes },
    abilities: { str: 14, dex: 16, con: 14, int: 10, wis: 16, cha: 8 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      weapons,
      archetypes,
      ...extra,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

const UNARMED = {
  name: "Unarmed Strike",
  group: UNARMED_STRIKE_GROUP,
  category: "melee" as const,
  attackAbility: "str" as const,
  damageDice: "1d10",
};
const LONGSWORD = {
  name: "Longsword",
  group: "longsword",
  weaponGroups: ["bladesHeavy"],
  category: "melee" as const,
  attackAbility: "str" as const,
  damageDice: "1d8",
};

describe("compute() — a level 8 unchained monk's flurry line", () => {
  // Str 14 (+2), BAB 8 (full). Normal full attack +10/+5; the flurry adds one
  // attack at the highest bonus and takes no penalty: +10/+10/+5.
  const sheet = compute(makeDoc([{ tag: "monkUnchained", level: 8 }], [UNARMED, LONGSWORD]), ref);

  it("the sheet carries the unchained flurry", () => {
    expect(sheet.flurry).toEqual({
      style: "unchained",
      level: 8,
      bab: 8,
      babDelta: 0,
      penalty: 0,
      extraAttacks: 1,
      source: "flurry of blows",
      restriction: "unarmed strikes or monk weapons only",
    });
  });

  it("the unarmed strike's normal sequence is +10/+5", () => {
    const unarmed = sheet.attacks.find((a) => a.name === "Unarmed Strike")!;
    expect(unarmed.attack.iteratives).toEqual([10, 5]);
  });

  it("its flurry sequence is +10/+10/+5", () => {
    const unarmed = sheet.attacks.find((a) => a.name === "Unarmed Strike")!;
    expect(unarmed.flurry).toEqual([10, 10, 5]);
  });

  it("the longsword carries no flurry line", () => {
    expect(sheet.attacks.find((a) => a.name === "Longsword")!.flurry).toBeUndefined();
  });
});

describe("compute() — a level 8 chained monk's flurry line", () => {
  // Str 14 (+2), BAB 6 (medium). Normal full attack +8/+3; the flurry runs off
  // monk level 8 as BAB at -2 on every attack: +8/+8/+3/+3.
  const sheet = compute(makeDoc([{ tag: "monk", level: 8 }], [UNARMED]), ref);

  it("the flurry runs off monk level, not true BAB", () => {
    expect(sheet.bab).toBe(6);
    expect(sheet.flurry?.bab).toBe(8);
    expect(sheet.flurry?.babDelta).toBe(2);
  });

  it("normal +8/+3, flurry +8/+8/+3/+3", () => {
    const unarmed = sheet.attacks.find((a) => a.name === "Unarmed Strike")!;
    expect(unarmed.attack.iteratives).toEqual([8, 3]);
    expect(unarmed.flurry).toEqual([8, 8, 3, 3]);
  });
});

describe("compute() — a multiclass chained monk", () => {
  // Monk 5 / fighter 5: true BAB is 3 + 5 = 8. The flurry substitutes the monk
  // levels' own contribution with monk level (5 instead of 3), so it runs off
  // 10: one extra attack duplicating the top of a two-attack sequence, at -2.
  const sheet = compute(
    makeDoc(
      [
        { tag: "monk", level: 5 },
        { tag: "fighter", level: 5 },
      ],
      [UNARMED],
    ),
    ref,
  );

  it("monk level replaces the BAB the monk levels granted, not the whole BAB", () => {
    expect(sheet.bab).toBe(8);
    expect(sheet.flurry?.bab).toBe(10);
  });

  it("flurry +10/+10/+5 (10 + Str 2 - 2 penalty, iteratives off 10)", () => {
    const unarmed = sheet.attacks.find((a) => a.name === "Unarmed Strike")!;
    expect(unarmed.attack.iteratives).toEqual([10, 5]);
    expect(unarmed.flurry).toEqual([10, 10, 5]);
  });
});

describe("compute() — a level 8 zen archer's flurry line", () => {
  // Dex 16 (+3), BAB 6. Longbow +9/+4 normally; the flurry runs off monk level
  // 8 as BAB at -2: +9/+9/+4/+4. The unarmed strike carries none.
  const LONGBOW = {
    name: "Longbow",
    group: "longbow",
    weaponGroups: ["bows"],
    category: "ranged" as const,
    attackAbility: "dex" as const,
    damageDice: "1d8",
  };
  const sheet = compute(
    makeDoc([{ tag: "monk", level: 8 }], [UNARMED, LONGBOW], ["monk:zen-archer"]),
    ref,
  );

  it("the bow carries the flurry sequence", () => {
    const bow = sheet.attacks.find((a) => a.name === "Longbow")!;
    expect(bow.attack.iteratives).toEqual([9, 4]);
    expect(bow.flurry).toEqual([9, 9, 4, 4]);
  });

  it("the unarmed strike does not, and the reminder names the bow", () => {
    expect(sheet.attacks.find((a) => a.name === "Unarmed Strike")!.flurry).toBeUndefined();
    expect(sheet.flurry?.restriction).toBe("bows only, without Rapid Shot or Manyshot");
  });
});

describe("compute() — a level 8 sacred fist warpriest's flurry line", () => {
  // Sacred fist (Advanced Class Guide): flurry as a monk of his warpriest
  // level, but "the sacred fist's attack bonus from warpriest levels does not
  // count as his warpriest level". Str 14 (+2), BAB 6 (medium): normal +8/+3,
  // flurry at the real BAB with -2 and two extra attacks at 8th: +6/+6/+1/+1.
  const sheet = compute(
    makeDoc([{ tag: "warpriest", level: 8 }], [UNARMED], ["warpriest:sacred-fist"]),
    ref,
  );

  it("flurries at warpriest level with no BAB substitution", () => {
    expect(sheet.flurry?.level).toBe(8);
    expect(sheet.flurry?.babDelta).toBe(0);
    expect(sheet.flurry?.extraAttacks).toBe(2);
  });

  it("normal +8/+3, flurry +6/+6/+1/+1", () => {
    const unarmed = sheet.attacks.find((a) => a.name === "Unarmed Strike")!;
    expect(unarmed.attack.iteratives).toEqual([8, 3]);
    expect(unarmed.flurry).toEqual([6, 6, 1, 1]);
  });

  it("a warpriest without the archetype has no flurry", () => {
    expect(
      compute(makeDoc([{ tag: "warpriest", level: 8 }], [UNARMED]), ref).flurry,
    ).toBeUndefined();
  });
});

describe("compute() — a sensei", () => {
  it("has no flurry: Advice replaces it", () => {
    const sheet = compute(makeDoc([{ tag: "monk", level: 5 }], [UNARMED], ["monk:sensei"]), ref);
    expect(sheet.flurry).toBeUndefined();
    expect(sheet.attacks[0]!.flurry).toBeUndefined();
  });
});

describe("compute() — a monk 10 / Champion of Irori 5", () => {
  // Martial Artist stacks the levels: flurry as a monk of 15th, three extra
  // attacks. True BAB 7 (monk, medium) + 5 (champion, full) = 12; flurry BAB
  // 10 + 5 = 15. Str 14 (+2): normal +14/+9/+4, flurry +15/+15/+10/+10/+5/+5.
  const sheet = compute(
    makeDoc(
      [
        { tag: "monk", level: 10 },
        { tag: "championOfIrori", level: 5 },
      ],
      [UNARMED],
    ),
    ref,
  );

  it("flurries at 15th level", () => {
    expect(sheet.flurry?.level).toBe(15);
    expect(sheet.flurry?.extraAttacks).toBe(3);
  });

  it("normal +14/+9/+4, flurry +15/+15/+10/+10/+5/+5", () => {
    const unarmed = sheet.attacks[0]!;
    expect(unarmed.attack.iteratives).toEqual([14, 9, 4]);
    expect(unarmed.flurry).toEqual([15, 15, 10, 10, 5, 5]);
  });

  it("the class feature summary reads the stacked level", () => {
    const feature = sheet.classFeatures.find((f) => f.name === "Flurry of Blows");
    expect(feature?.detail).toStartWith("+13/+13/+8/+8/+3/+3");
  });
});

describe("compute() — a level 8 elemental ascetic kineticist", () => {
  // Elemental Flurry: a monk's flurry at kineticist level, fists only. BAB 6
  // (medium), flurry BAB 8, Str 14 (+2): unarmed +8/+3, flurry +8/+8/+3/+3.
  const SAI = {
    name: "Sai",
    group: "sai",
    weaponGroups: ["monk"],
    category: "melee" as const,
    attackAbility: "str" as const,
    damageDice: "1d4",
  };
  const sheet = compute(
    makeDoc([{ tag: "kineticist", level: 8 }], [UNARMED, SAI], ["kineticist:elemental-ascetic"]),
    ref,
  );

  it("the unarmed strike carries the flurry, the sai doesn't", () => {
    expect(sheet.attacks.find((a) => a.name === "Unarmed Strike")!.flurry).toEqual([8, 8, 3, 3]);
    expect(sheet.attacks.find((a) => a.name === "Sai")!.flurry).toBeUndefined();
  });
});

describe("compute() — a level 11 Jistkan artificer with Flurrying Arm", () => {
  // Class level as monk level, one extra attack. BAB 8 (medium), flurry BAB
  // 11, Str 14 (+2): normal +10/+5, flurry +11/+11/+6/+1.
  const doc = makeDoc([{ tag: "magus", level: 11 }], [UNARMED], ["magus:jistkan-artificer"], {
    magusArcana: ["flurrying_arm"],
  });

  it("one extra attack off class level as base attack bonus", () => {
    const unarmed = compute(doc, ref).attacks[0]!;
    expect(unarmed.attack.iteratives).toEqual([10, 5]);
    expect(unarmed.flurry).toEqual([11, 11, 6, 1]);
  });

  it("no arcana, no flurry", () => {
    const without = makeDoc([{ tag: "magus", level: 11 }], [UNARMED], ["magus:jistkan-artificer"]);
    expect(compute(without, ref).flurry).toBeUndefined();
  });
});

describe("compute() — a level 7 menhir guardian's claws", () => {
  // Claws: shifter claws at monk level. BAB 5, Str 14 (+2): claw +7; flurry
  // BAB 7 at -2: +7/+7/+2.
  const sheet = compute(makeDoc([{ tag: "monk", level: 7 }], [], ["monk:menhir-guardian"]), ref);

  it("the claw line carries the flurry sequence", () => {
    const claw = sheet.naturalAttacks?.find((a) => a.name === "Claw");
    expect(claw?.attackBonus).toBe(7);
    expect(claw?.flurry).toEqual([7, 7, 2]);
  });
});

describe("compute() — no monk levels", () => {
  it("leaves both the sheet's flurry and every weapon's flurry line off", () => {
    const sheet = compute(makeDoc([{ tag: "fighter", level: 8 }], [UNARMED]), ref);
    expect(sheet.flurry).toBeUndefined();
    expect(sheet.attacks[0]!.flurry).toBeUndefined();
  });
});
