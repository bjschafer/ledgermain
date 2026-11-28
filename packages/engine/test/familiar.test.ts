import { describe, expect, it } from "bun:test";

import type { CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  buildRollData,
  compute,
  deriveFamiliar,
  type DerivedFamiliar,
  type FamiliarMasterInputs,
} from "../src/index.js";

/**
 * Hand-computed fixture: the owner's actual familiar, "Mortlach" the cat,
 * bonded to an arcanist 4 master. This worktree's vendored data has no
 * Arcanist class (a parallel agent is adding it elsewhere), so the master
 * side is stood in with a wizard 4 — which, for the numbers this fixture
 * actually exercises, is identical: PF1 Arcanist shares the Wizard's BAB
 * tier (low, "3/4"... actually 1/2/level) and save tiers (poor Fort/Ref,
 * good Will), and `hp.max` is forced via `settings.statOverrides["hp.max"]`
 * to the fixture's stated 25 regardless of either class's HD. This gives
 * BAB +2, base saves Fort 1/Ref 1/Will 4, and max HP 25 — exactly the
 * task's stated arcanist-4 numbers — without depending on arcanist refdata.
 */
const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function makeMasterDoc(overrides: Partial<CharacterDoc["build"]> = {}): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Master",
      race: raceId("Human"),
      classes: [{ tag: "wizard", level: 4 }],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 20, wis: 12, cha: 10 },
    build: {
      feats: [],
      skillRanks: { ste: 1, per: 3, sen: 2, spl: 4, acr: 1, lin: 1 },
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      settings: { statOverrides: { "hp.max": 25 } },
      ...overrides,
    },
    live: {
      hp: { current: 25, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  } as CharacterDoc;
}

describe("deriveFamiliar (Mortlach the cat, hand-computed fixture)", () => {
  const doc = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
  const sheet = compute(doc, ref);

  // Sanity check on the wizard-4 stand-in producing the stated arcanist-4 numbers.
  it("master stand-in reproduces the stated arcanist-4 numbers", () => {
    expect(sheet.bab).toBe(2);
    expect(sheet.hp.max).toBe(25);
    expect(sheet.saves.fort.components.find((c) => c.type === "base")?.value).toBe(1);
    expect(sheet.saves.ref.components.find((c) => c.type === "base")?.value).toBe(1);
    expect(sheet.saves.will.components.find((c) => c.type === "base")?.value).toBe(4);
  });

  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
  const familiar = deriveFamiliar(doc, master, rollData);

  it("derives a familiar", () => {
    expect(familiar).toBeDefined();
  });

  it("HP 12, Init +2, Speed 30 ft", () => {
    expect(familiar!.hp.max).toBe(12);
    expect(familiar!.init).toBe(2);
    expect(familiar!.speeds.land).toBe(30);
  });

  it("AC 16 (10 +2 Dex +2 size +2 natural), touch 14, flat-footed 14", () => {
    expect(familiar!.ac.normal).toBe(16);
    expect(familiar!.ac.touch).toBe(14);
    expect(familiar!.ac.flatFooted).toBe(14);
  });

  it("Saves: Fort +1, Ref +4, Will +5 (better-of the two base saves + familiar's own ability mods)", () => {
    expect(familiar!.saves.fort).toBe(1);
    expect(familiar!.saves.ref).toBe(4);
    expect(familiar!.saves.will).toBe(5);
  });

  it("Attacks: bite +6 (1d3-4), 2 claws +6 (1d2-4)", () => {
    const bite = familiar!.attacks.find((a) => a.name === "Bite");
    const claw = familiar!.attacks.find((a) => a.name === "Claw");
    expect(bite).toMatchObject({ attack: 6, damageDice: "1d3", damageBonus: -4 });
    expect(claw).toMatchObject({ attack: 6, damageDice: "1d2", damageBonus: -4, count: 2 });
  });

  it("CMB +2, CMD 8", () => {
    expect(familiar!.cmb).toBe(2);
    expect(familiar!.cmd).toBe(8);
  });

  it("Skills: Stealth +18, Perception +7, Acrobatics +6, Climb +6, Sense Motive +3, Spellcraft +2, Linguistics -1", () => {
    expect(familiar!.skills.ste!.total).toBe(18);
    expect(familiar!.skills.per!.total).toBe(7);
    expect(familiar!.skills.acr!.total).toBe(6);
    expect(familiar!.skills.clm!.total).toBe(6);
    expect(familiar!.skills.sen!.total).toBe(3);
    expect(familiar!.skills.spl!.total).toBe(2);
    expect(familiar!.skills.lin!.total).toBe(-1);
  });

  it("shared Mage Armor (+4 armor) yields AC 20, touch 14, flat-footed 18", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "mage-armor-1",
            name: "Mage Armor",
            changes: [{ target: "aac", type: "untyped", formula: "4" }],
          },
        ],
        familiar: { sharedBuffIds: ["mage-armor-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    expect(buffedFamiliar!.ac.normal).toBe(20);
    expect(buffedFamiliar!.ac.touch).toBe(14);
    expect(buffedFamiliar!.ac.flatFooted).toBe(18);
  });

  it("excludeMaster Mage Armor lands on the familiar but NOT the master (Share Spells)", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "mage-armor-1",
            name: "Mage Armor",
            changes: [{ target: "aac", type: "untyped", formula: "4" }],
            excludeMaster: true,
          },
        ],
        familiar: { sharedBuffIds: ["mage-armor-1"] },
      },
    };
    // Master's own sheet ignores the excluded buff (unarmored wizard stays AC 10)...
    const masterSheet = compute(withBuff, ref);
    expect(masterSheet.ac.normal).toBe(10);
    // ...while the familiar still gets the shared +4 armor.
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    expect(buffedFamiliar!.ac.normal).toBe(20);
  });

  it("a paused shared buff reaches neither the master nor the familiar", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "mage-armor-1",
            name: "Mage Armor",
            changes: [{ target: "aac", type: "untyped", formula: "4" }],
            paused: true,
          },
        ],
        familiar: { sharedBuffIds: ["mage-armor-1"] },
      },
    };
    expect(compute(withBuff, ref).ac.normal).toBe(10);
    const pausedFamiliar = deriveFamiliar(withBuff, master, rollData);
    const bareFamiliar = deriveFamiliar(
      { ...withBuff, live: { ...withBuff.live, activeBuffs: [] } },
      master,
      rollData,
    );
    expect(pausedFamiliar!.ac.normal).toBe(bareFamiliar!.ac.normal);
  });

  it("issue #44: shared Bless (+1 morale attack) raises bite/claw attack, not damage", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "bless-1",
            name: "Bless",
            changes: [{ target: "attack", type: "morale", formula: "1" }],
          },
        ],
        familiar: { sharedBuffIds: ["bless-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    const bite = buffedFamiliar!.attacks.find((a) => a.name === "Bite");
    const claw = buffedFamiliar!.attacks.find((a) => a.name === "Claw");
    expect(bite).toMatchObject({ attack: 7, damageDice: "1d3", damageBonus: -4 });
    expect(claw).toMatchObject({ attack: 7, damageDice: "1d2", damageBonus: -4, count: 2 });
  });

  it("issue #44: a shared damage buff raises every attack's damage bonus", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "damage-buff-1",
            name: "Bard's Song",
            changes: [{ target: "damage", type: "morale", formula: "2" }],
          },
        ],
        familiar: { sharedBuffIds: ["damage-buff-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    const bite = buffedFamiliar!.attacks.find((a) => a.name === "Bite");
    expect(bite).toMatchObject({ attack: 6, damageBonus: -2 });
  });

  it("issue #44: shared Expeditious Retreat (+30 enhancement landSpeed) raises land speed to 60", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "expeditious-1",
            name: "Expeditious Retreat",
            changes: [{ target: "landSpeed", type: "enhancement", formula: "30" }],
          },
        ],
        familiar: { sharedBuffIds: ["expeditious-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    expect(buffedFamiliar!.speeds.land).toBe(60);
  });

  it("issue #44: shared init bonus raises initiative", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "init-1",
            name: "Heroism",
            changes: [{ target: "init", type: "luck", formula: "2" }],
          },
        ],
        familiar: { sharedBuffIds: ["init-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData);
    expect(buffedFamiliar!.init).toBe(familiar!.init + 2);
  });

  it("issue #44: a shared Dex buff cascades coherently into AC, Ref, attack, and Stealth", () => {
    const withBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "cats-grace-1",
            name: "Cat's Grace",
            changes: [{ target: "dex", type: "enhancement", formula: "4" }],
          },
        ],
        familiar: { sharedBuffIds: ["cats-grace-1"] },
      },
    };
    const buffedFamiliar = deriveFamiliar(withBuff, master, rollData)!;
    // Dex mod moves from +2 (score 15) to +4 (score 19) — a +2 delta that
    // should show up identically everywhere Dex feeds into the sheet.
    expect(buffedFamiliar.abilities.dex).toEqual({ score: 19, mod: 4 });
    expect(buffedFamiliar.ac.normal).toBe(familiar!.ac.normal + 2);
    expect(buffedFamiliar.ac.touch).toBe(familiar!.ac.touch + 2);
    // Flat-footed AC never includes Dex, so it's untouched.
    expect(buffedFamiliar.ac.flatFooted).toBe(familiar!.ac.flatFooted);
    expect(buffedFamiliar.saves.ref).toBe(familiar!.saves.ref + 2);
    // Attack uses the (higher) Dex mod instead of Str for the better-of.
    const bite = buffedFamiliar.attacks.find((a) => a.name === "Bite");
    expect(bite?.attack).toBe(familiar!.attacks.find((a) => a.name === "Bite")!.attack + 2);
    expect(buffedFamiliar.skills.ste!.total).toBe(familiar!.skills.ste!.total + 2);
    expect(buffedFamiliar.init).toBe(familiar!.init + 2);
  });

  it("issue #44: an active-but-unshared buff contributes nothing to the familiar", () => {
    const withUnsharedBuff: CharacterDoc = {
      ...doc,
      live: {
        ...doc.live,
        activeBuffs: [
          {
            instanceId: "bless-unshared",
            name: "Bless",
            changes: [{ target: "attack", type: "morale", formula: "1" }],
          },
        ],
        familiar: { sharedBuffIds: [] }, // NOT shared
      },
    };
    const unsharedFamiliar = deriveFamiliar(withUnsharedBuff, master, rollData);
    expect(unsharedFamiliar!.attacks).toEqual(familiar!.attacks);
    expect(unsharedFamiliar!.ac).toEqual(familiar!.ac);
  });

  it("special abilities at master level 4: Alertness/Improved Evasion/Share Spells/Empathic Link (L1) + Deliver Touch Spells (L3)", () => {
    const names = familiar!.specialAbilities.map((a) => a.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "Alertness",
        "Improved Evasion",
        "Share Spells",
        "Empathic Link",
        "Deliver Touch Spells",
      ]),
    );
    expect(names).not.toContain("Speak with Master");
    expect(familiar!.naturalArmor).toBe(2);
    expect(familiar!.abilities.int.score).toBe(7);
    expect(familiar!.spellResistance).toBeUndefined();
  });
});

/**
 * A GM grant written onto the familiar itself (`build.familiar.changes`): +2
 * Int and +4 Reflex for Mortlach. Same master stand-in as above, so the
 * baseline is Int 7 (ML 4 table), Ref +4, Spellcraft +2 (4 ranks, Int -2),
 * Linguistics -1 (1 rank, Int -2).
 */
describe("deriveFamiliar — permanent changes on the familiar", () => {
  const doc = makeMasterDoc({
    familiar: {
      speciesId: "cat",
      name: "Mortlach",
      changes: [
        { target: "int", type: "untyped", formula: "2" },
        { target: "ref", type: "untyped", formula: "4" },
      ],
    },
  });
  const sheet = compute(doc, ref);
  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
  const familiar = deriveFamiliar(doc, master, rollData);

  it("Int 9 (table 7 +2), cascading into Int skills: Spellcraft +3, Linguistics +0", () => {
    expect(familiar!.abilities.int).toEqual({ score: 9, mod: -1 });
    expect(familiar!.skills.spl!.total).toBe(3);
    expect(familiar!.skills.lin!.total).toBe(0);
  });

  it("Ref +8 (+4 on top of the baseline +4)", () => {
    expect(familiar!.saves.ref).toBe(8);
  });

  it("stays off the master's own sheet", () => {
    expect(sheet.abilities.int.total).toBe(20);
    expect(sheet.saves.ref.total).toBe(compute(makeMasterDoc(), ref).saves.ref.total);
  });
});

/**
 * Hand-computed fixtures for two of the Ultimate Magic "New Familiars" table
 * additions (also mirrored on d20pfsrd.com's Familiars page), reusing the
 * same arcanist-4 master stand-in (BAB +2, base saves Fort 1/Ref 1/Will 4,
 * max HP 25) as the cat fixture above so the master-side numbers are already
 * verified. Both are 1-HD Tiny creatures at master level 4: Int 7
 * (5 + ceil(4/2)), +2 natural armor from the familiar table.
 */
describe("deriveFamiliar — Ultimate Magic species (hand-computed fixtures)", () => {
  const doc = makeMasterDoc({ familiar: { speciesId: "spider", name: "Charlotte" } });
  const sheet = compute(doc, ref);
  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
  const familiar = deriveFamiliar(doc, master, rollData);

  it("Spider (scarlet): Str 3, Dex 21, Con 10, Wis 10, Cha 2 (vermin base saves 2/0/0)", () => {
    expect(familiar!.abilities.str).toEqual({ score: 3, mod: -4 });
    expect(familiar!.abilities.dex).toEqual({ score: 21, mod: 5 });
  });

  it("HP 12; AC 20 (10 +5 Dex +3 natural +2 size), touch 17, flat-footed 15", () => {
    expect(familiar!.hp.max).toBe(12);
    expect(familiar!.ac).toMatchObject({ normal: 20, touch: 17, flatFooted: 15 });
  });

  it("Saves: Fort +2, Ref +6, Will +4 (vermin's own base beats the master's for Fort, master's wins the rest)", () => {
    // fort: max(species 2, master 1) + conMod 0 = 2. ref: max(species 0,
    // master 1) + dexMod 5 = 6. will: max(species 0, master 4) + wisMod 0 = 4.
    expect(familiar!.saves).toEqual({ fort: 2, ref: 6, will: 4 });
  });

  it("Bite +9 (1d3-4 plus poison), CMB +5, CMD 11", () => {
    const bite = familiar!.attacks.find((a) => a.name === "Bite");
    expect(bite).toMatchObject({ attack: 9, damageDice: "1d3", damageBonus: -4 });
    expect(familiar!.cmb).toBe(5);
    expect(familiar!.cmd).toBe(11);
  });

  it("Skills: Stealth +21, Climb +21, Acrobatics +17 (both the universal climb-speed +8 and the species' own printed +8 Climb racial mod apply)", () => {
    expect(familiar!.skills.ste!.total).toBe(21);
    expect(familiar!.skills.clm!.total).toBe(21);
    expect(familiar!.skills.acr!.total).toBe(17);
  });
});

describe("deriveFamiliar — Turtle (hand-computed fixture)", () => {
  const doc = makeMasterDoc({ familiar: { speciesId: "turtle", name: "Shelldon" } });
  const sheet = compute(doc, ref);
  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
  const familiar = deriveFamiliar(doc, master, rollData);

  it("HP 12; AC 18 (10 -2 Dex +8 natural +2 size), touch 10, flat-footed 20", () => {
    // naturalArmor: species' own +6 + the ML1-4 familiar-table +2 = 8.
    expect(familiar!.hp.max).toBe(12);
    expect(familiar!.naturalArmor).toBe(8);
    expect(familiar!.ac).toMatchObject({ normal: 18, touch: 10, flatFooted: 20 });
  });

  it("Saves: Fort +1, Ref +0, Will +5", () => {
    // fort: max(2,1) + conMod(-1) = 1. ref: max(2,1) + dexMod(-2) = 0.
    // will: max(0,4) + wisMod(1) = 5.
    expect(familiar!.saves).toEqual({ fort: 1, ref: 0, will: 5 });
  });

  it("Bite +2 (1d3-4), CMB -2, CMD 4", () => {
    const bite = familiar!.attacks.find((a) => a.name === "Bite");
    expect(bite).toMatchObject({ attack: 2, damageDice: "1d3", damageBonus: -4 });
    expect(familiar!.cmb).toBe(-2);
    expect(familiar!.cmd).toBe(4);
  });

  it("turtle's published master bonus is a typed natural armor bonus, not untyped", () => {
    const withoutFamiliar = makeMasterDoc();
    const baseline = compute(withoutFamiliar, ref);
    const withTurtle = compute(doc, ref);
    expect(withTurtle.ac.normal).toBe(baseline.ac.normal + 1);
    const comp = withTurtle.ac.components.find((c) => c.source === "Turtle (familiar: Shelldon)");
    expect(comp).toMatchObject({ type: "natural", value: 1, applied: true });
  });
});

/**
 * Hand-computed fixture for the rabbit familiar — PF1 has no familiar
 * literally named "Rabbit"; the closest published option is the "Arctic
 * Hare" on the Familiars table (Ultimate Wilderness p.191, reprinted from
 * the Reign of Winter Player's Guide p.10 — cross-checked against
 * d20pfsrd.com's "Table: Familiars and Special Abilities" and Archives of
 * Nethys's Arctic Hare stat block, which agree on both the stat block and
 * the master's +4 Initiative bonus). Same arcanist-4 master stand-in as the
 * fixtures above: BAB +2, base saves Fort 1/Ref 1/Will 4, max HP 25. Rabbit
 * (Arctic Hare) base stats: Tiny, Str 3 (-4), Dex 16 (+3), Con 9 (-1),
 * Wis 12 (+1), Cha 5 (-3); AC 15 (+3 Dex, +2 size, no natural armor); Fort
 * +1/Ref +5/Will +1 (reverse-derives to the standard 2/2/0 ANIMAL
 * progression); Speed 50 ft.; Bite -2 (1d3-4).
 */
describe("deriveFamiliar — Rabbit (hand-computed fixture)", () => {
  const doc = makeMasterDoc({ familiar: { speciesId: "rabbit", name: "Clover" } });
  const sheet = compute(doc, ref);
  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
  const familiar = deriveFamiliar(doc, master, rollData);

  it("HP 12, Init +3, Speed 50 ft", () => {
    expect(familiar!.hp.max).toBe(12);
    expect(familiar!.init).toBe(3);
    expect(familiar!.speeds.land).toBe(50);
  });

  it("AC 17 (10 +3 Dex +2 size +2 natural [ML1-4 table bonus]), touch 15, flat-footed 14", () => {
    // naturalArmor: species' own 0 + the ML1-4 familiar-table +2 = 2.
    expect(familiar!.naturalArmor).toBe(2);
    expect(familiar!.ac).toMatchObject({ normal: 17, touch: 15, flatFooted: 14 });
  });

  it("Saves: Fort +1, Ref +5, Will +5 (better-of the two base saves + familiar's own ability mods)", () => {
    // fort: max(species 2, master 1) + conMod(-1) = 1. ref: max(species 2,
    // master 1) + dexMod(3) = 5. will: max(species 0, master 4) + wisMod(1) = 5.
    expect(familiar!.saves).toEqual({ fort: 1, ref: 5, will: 5 });
  });

  it("Bite +7 (1d3-4), CMB +3, CMD 9", () => {
    // attack: master bab 2 + max(strMod -4, dexMod 3) 3 + size 2 = 7.
    // cmb: Tiny uses Dex for CMB: master bab 2 + dexMod 3 + sizeSpecial -2 = 3.
    // cmd: 10 + master bab 2 + strMod -4 + dexMod 3 + sizeSpecial -2 = 9.
    const bite = familiar!.attacks.find((a) => a.name === "Bite");
    expect(bite).toMatchObject({ attack: 7, damageDice: "1d3", damageBonus: -4 });
    expect(familiar!.cmb).toBe(3);
    expect(familiar!.cmd).toBe(9);
  });

  it("Skills: Stealth +15, Acrobatics +7, Perception +7 (no racial mods; the printed +4 in-snow Stealth is situational and not modeled)", () => {
    // Stealth: 1 rank + 3 Dex + 3 class-skill + 8 Tiny size = 15.
    // Acrobatics: 1 rank + 3 Dex + 3 class-skill = 7.
    // Perception: 3 ranks + 1 Wis + 3 class-skill = 7.
    expect(familiar!.skills.ste!.total).toBe(15);
    expect(familiar!.skills.acr!.total).toBe(7);
    expect(familiar!.skills.per!.total).toBe(7);
  });

  it("rabbit familiar grants the master +4 Initiative", () => {
    const baseline = compute(makeMasterDoc(), ref);
    expect(sheet.initiative.total).toBe(baseline.initiative.total + 4);
  });
});

describe("deriveFamiliar edge cases", () => {
  const doc = makeMasterDoc();
  const sheet = compute(doc, ref);
  const master: FamiliarMasterInputs = {
    maxHp: sheet.hp.max,
    bab: sheet.bab,
    baseSaves: { fort: 1, ref: 1, will: 4 },
  };
  const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);

  it("returns undefined with no build.familiar", () => {
    expect(deriveFamiliar(doc, master, rollData)).toBeUndefined();
  });

  it("returns undefined for an unknown species id (soft fail, no crash)", () => {
    const withUnknown: CharacterDoc = {
      ...doc,
      build: { ...doc.build, familiar: { speciesId: "dire-tiger", name: "Rex" } },
    };
    expect(deriveFamiliar(withUnknown, master, rollData)).toBeUndefined();
  });
});

describe("tracked familiar (build.familiar): master-side bonuses", () => {
  const baseline = compute(makeMasterDoc(), ref);

  it("cat familiar grants the master +3 Stealth (reusing familiars.ts's table)", () => {
    const doc = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
    const sheet = compute(doc, ref);
    expect(sheet.skills.ste!.total).toBe(baseline.skills.ste!.total + 3);
  });

  it("familiar in reach (default true) grants +2 Perception / +2 Sense Motive (Alertness)", () => {
    const doc = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
    const sheet = compute(doc, ref);
    expect(sheet.skills.per!.total).toBe(baseline.skills.per!.total + 2);
    expect(sheet.skills.sen!.total).toBe(baseline.skills.sen!.total + 2);
  });

  it("toggling familiarInReach off removes the Alertness bonus", () => {
    const doc: CharacterDoc = {
      ...makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } }),
      live: { ...makeMasterDoc().live, familiarInReach: false },
    };
    const sheet = compute(doc, ref);
    expect(sheet.skills.per!.total).toBe(baseline.skills.per!.total);
    expect(sheet.skills.sen!.total).toBe(baseline.skills.sen!.total);
    // Stealth (the species bonus, unrelated to Alertness) is unaffected by the toggle.
    expect(sheet.skills.ste!.total).toBe(baseline.skills.ste!.total + 3);
  });

  it("no familiar at all means no Alertness bonus even though the default is 'in reach'", () => {
    expect(compute(makeMasterDoc(), ref)).toEqual(baseline);
  });

  it("owner's full acceptance numbers: Stealth +7, Perception +6, Sense Motive +5 contribution stack", () => {
    // "from your contributions' perspective" per the coordinator's scope-add:
    // 1 rank + 3 Dex + 3 familiar (Stealth); 3 ranks + 1 Wis + 2 Alertness (Perception);
    // 2 ranks + 1 Wis + 2 Alertness (Sense Motive). This doc's master has Dex 10 (mod
    // +0), not the owner's real Dex 16 — that's a different agent's racial-trait work
    // (Whispering Wind +4) layering on top, out of scope here — so we assert the
    // Stealth/Perception/Sense Motive DELTA our own contributions add over a no-familiar
    // baseline, matching the coordinator's numbers modulo the Dex/racial pieces owned
    // by other agents.
    const doc = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
    const sheet = compute(doc, ref);
    // Stealth: 1 rank + 0 Dex (this doc) + 3 familiar = baseline + 3.
    expect(sheet.skills.ste!.total).toBe(1 + 0 + 3);
    // Perception: 3 ranks + 1 Wis + 2 Alertness.
    expect(sheet.skills.per!.total).toBe(3 + 1 + 2);
    // Sense Motive: 2 ranks + 1 Wis + 2 Alertness.
    expect(sheet.skills.sen!.total).toBe(2 + 1 + 2);
  });
});

describe("deriveFamiliar own active conditions", () => {
  // Same Mortlach-the-cat / arcanist-4 stand-in fixture as the hand-computed
  // fixture above: bite +6 (1d3-4), Fort +1/Ref +4/Will +5, Perception +7 —
  // hand-verified baseline reused for the deltas below.
  function catWithConditions(conditions?: string[]): CharacterDoc {
    const base = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
    return conditions ? { ...base, live: { ...base.live, familiar: { conditions } } } : base;
  }

  function deriveWithConditions(conditions?: string[]) {
    const doc = catWithConditions(conditions);
    const sheet = compute(doc, ref);
    const master: FamiliarMasterInputs = {
      maxHp: sheet.hp.max,
      bab: sheet.bab,
      baseSaves: { fort: 1, ref: 1, will: 4 },
    };
    const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
    return deriveFamiliar(doc, master, rollData)!;
  }

  it("shaken (-2 attack, -2 all saves, -2 skills — global 'skills' target)", () => {
    const familiar = deriveWithConditions(["shaken"]);
    // baseline bite attack 6 (see catWithConditions's comment above) - 2 (shaken) = 4.
    expect(familiar.attacks.find((a) => a.name === "Bite")).toMatchObject({
      attack: 4,
      damageBonus: -4,
    });
    expect(familiar.saves).toEqual({ fort: -1, ref: 2, will: 3 });
    expect(familiar.skills.per!.total).toBe(5);
  });

  it("is independent of the master's own live.conditions (no active conditions -> unaffected baseline)", () => {
    const familiar = deriveWithConditions();
    expect(familiar.attacks.find((a) => a.name === "Bite")).toMatchObject({
      attack: 6,
      damageBonus: -4,
    });
    expect(familiar.saves).toEqual({ fort: 1, ref: 4, will: 5 });
    expect(familiar.skills.per!.total).toBe(7);
  });
});

describe("deriveFamiliar own ability damage, drain and penalty", () => {
  // Same Mortlach fixture: Dex 15 (+2) gives AC 16/touch 14/flat-footed 14,
  // Init +2, Ref +4, CMB +2 (Tiny: Dex-based), CMD 8, bite +6 (Dex > Str),
  // Stealth +18, Acrobatics +6. CRB p. 555: every 2 points of damage or
  // penalty is -1 to the modifier; drain lowers the score itself.
  function derive(live: NonNullable<CharacterDoc["live"]["familiar"]>) {
    const base = makeMasterDoc({ familiar: { speciesId: "cat", name: "Mortlach" } });
    const doc = { ...base, live: { ...base.live, familiar: live } };
    const sheet = compute(doc, ref);
    const master: FamiliarMasterInputs = {
      maxHp: sheet.hp.max,
      bab: sheet.bab,
      baseSaves: { fort: 1, ref: 1, will: 4 },
    };
    const rollData = buildRollData(doc, ref, sheet.abilities, sheet.speeds, sheet.bab);
    return deriveFamiliar(doc, master, rollData)!;
  }

  function expectDexModDownOne(familiar: DerivedFamiliar) {
    expect(familiar.abilities.dex.mod).toBe(1);
    expect(familiar.ac).toMatchObject({ normal: 15, touch: 13, flatFooted: 14 });
    expect(familiar.init).toBe(1);
    expect(familiar.saves.ref).toBe(3);
    expect(familiar.cmb).toBe(1);
    expect(familiar.cmd).toBe(7);
    expect(familiar.attacks.find((a) => a.name === "Bite")).toMatchObject({ attack: 5 });
    expect(familiar.skills.ste!.total).toBe(17);
    expect(familiar.skills.acr!.total).toBe(5);
  }

  it("3 Dex damage is -1 Dex mod (the odd point does nothing)", () => {
    expectDexModDownOne(derive({ abilityDamage: { dex: 3 } }));
  });

  it("2 Dex drain lowers the score to 13 (+1)", () => {
    const familiar = derive({ abilityDrain: { dex: 2 } });
    expect(familiar.abilities.dex.score).toBe(13);
    expectDexModDownOne(familiar);
  });

  it("2 points of Dex penalty is -1 Dex mod", () => {
    expectDexModDownOne(derive({ abilityPenalty: { dex: 2 } }));
  });

  it("1 Dex damage changes nothing", () => {
    const familiar = derive({ abilityDamage: { dex: 1 } });
    expect(familiar.abilities.dex.mod).toBe(2);
    expect(familiar.ac.normal).toBe(16);
  });

  it("Con damage lowers Fort but not HP, which is half the master's", () => {
    const familiar = derive({ abilityDamage: { con: 2 } });
    expect(familiar.saves.fort).toBe(0);
    expect(familiar.hp.max).toBe(12);
  });
});
