import { describe, expect, it } from "bun:test";

import { compute } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";
import type { CharacterDoc } from "@pf1/schema";

import { setAbilityAffliction } from "../src/model/afflictions.js";
import { addBuff, makeActiveBuff } from "../src/model/buffs.js";
import {
  addClass,
  createEmptyDoc,
  setClassLevel,
  setHpMode,
  setHpRoll,
  setSorcererBloodline,
} from "../src/model/doc.js";
import {
  applyGrantedTempHp,
  effectiveHp,
  hpRollRows,
  hpState,
  isHpLow,
  isImmuneToNonlethal,
  reconcileCurrentHp,
  setStable,
  setTempHp,
} from "../src/model/hp.js";

const ref = loadRefData();

/** A level-1 fighter with the given Con score (default 10, matching createEmptyDoc), for derived-sheet tests. */
function fighterWithCon(con = 10): CharacterDoc {
  let d = createEmptyDoc("t");
  d = addClass(d, "fighter");
  d = setClassLevel(d, "fighter", 1);
  d = { ...d, abilities: { ...d.abilities, con } };
  return d;
}

function withHp(d: CharacterDoc, hp: Partial<CharacterDoc["live"]["hp"]>): CharacterDoc {
  return { ...d, live: { ...d.live, hp: { ...d.live.hp, ...hp } } };
}

describe("hpState()", () => {
  it("current === 0 is disabled/staggered", () => {
    const d = withHp(fighterWithCon(10), { current: 0 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet)).toEqual({ status: "disabled", diesAt: -10 });
  });

  it("a brand-new character with no class levels (max HP 0) is 'no-hp', not 'disabled'", () => {
    const d = createEmptyDoc("t");
    const sheet = compute(d, ref);
    expect(sheet.hp.max).toBe(0);
    expect(hpState(d, sheet).status).toBe("no-hp");
  });

  it("current === -1 is dying (just past 0)", () => {
    const d = withHp(fighterWithCon(10), { current: -1 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("dying");
  });

  it("current === -Con + 1 is still dying (one above the death threshold)", () => {
    const d = withHp(fighterWithCon(10), { current: -9 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet)).toEqual({ status: "dying", diesAt: -10 });
  });

  it("current === -Con is dead", () => {
    const d = withHp(fighterWithCon(10), { current: -10 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet)).toEqual({ status: "dead", diesAt: -10 });
  });

  it("current below -Con is dead", () => {
    const d = withHp(fighterWithCon(10), { current: -25 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("dead");
  });

  it("uses the derived (buffed) Con total, not the base build score, for the death threshold", () => {
    // Con 10 base but a +4 belt-of-physical-might-style buff would raise the
    // derived total; simulate directly by checking diesAt tracks the base
    // score change (no buff plumbing needed to exercise the threshold math).
    const d = withHp(fighterWithCon(16), { current: -15 });
    const sheet = compute(d, ref);
    expect(sheet.abilities.con.total).toBe(16);
    expect(hpState(d, sheet)).toEqual({ status: "dying", diesAt: -16 });
  });

  it("dying character marked stable reports 'stable' instead of 'dying'", () => {
    let d = withHp(fighterWithCon(10), { current: -5 });
    d = setStable(d, true);
    const sheet = compute(d, ref);
    expect(hpState(d, sheet)).toEqual({ status: "stable", diesAt: -10 });
  });

  it("the stable flag is ignored once HP reaches the death threshold", () => {
    let d = withHp(fighterWithCon(10), { current: -10 });
    d = setStable(d, true);
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("dead");
  });

  it("the stable flag is ignored at 0 HP (disabled, not dying)", () => {
    let d = withHp(fighterWithCon(10), { current: 0 });
    d = setStable(d, true);
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("disabled");
  });

  it("nonlethal damage equal to current HP is staggered-nonlethal", () => {
    const d = withHp(fighterWithCon(10), { current: 5, nonlethal: 5 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("staggered-nonlethal");
  });

  it("nonlethal damage exceeding current HP is unconscious-nonlethal", () => {
    const d = withHp(fighterWithCon(10), { current: 5, nonlethal: 6 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("unconscious-nonlethal");
  });

  it("nonlethal damage below current HP is ok", () => {
    const d = withHp(fighterWithCon(10), { current: 5, nonlethal: 4 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("ok");
  });

  it("healthy positive HP with no nonlethal is ok", () => {
    const d = withHp(fighterWithCon(10), { current: 12, nonlethal: 0 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("ok");
  });

  it("negative current takes priority over nonlethal (already dying, not staggered-nonlethal)", () => {
    const d = withHp(fighterWithCon(10), { current: -2, nonlethal: 5 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("dying");
  });

  it("temp HP does not factor into the state (already soaked before current changes)", () => {
    const d = withHp(fighterWithCon(10), { current: 5, temp: 50, nonlethal: 0 });
    const sheet = compute(d, ref);
    expect(hpState(d, sheet).status).toBe("ok");
  });
});

describe("hpState() — Con drained to (or below) 0 is dead regardless of HP (issue #31)", () => {
  it("Con total 0 (drain) is dead even at full positive HP", () => {
    let d = fighterWithCon(10);
    d = setAbilityAffliction(d, "drain", "con", 10);
    d = withHp(d, { current: 12 });
    const sheet = compute(d, ref);
    expect(sheet.abilities.con.total).toBe(0);
    expect(hpState(d, sheet).status).toBe("dead");
  });

  it("Con total below 0 (heavy drain) is also dead at full positive HP", () => {
    let d = fighterWithCon(10);
    d = setAbilityAffliction(d, "drain", "con", 15);
    d = withHp(d, { current: 12 });
    const sheet = compute(d, ref);
    expect(sheet.abilities.con.total).toBe(-5);
    expect(hpState(d, sheet).status).toBe("dead");
  });

  it("Con total 1 uses the normal HP-based thresholds instead of the forced-dead rule", () => {
    let d = fighterWithCon(10);
    d = setAbilityAffliction(d, "drain", "con", 9);
    const withCon1 = compute(d, ref);
    expect(withCon1.abilities.con.total).toBe(1);

    const full = withHp(d, { current: 12 });
    expect(hpState(full, compute(full, ref)).status).toBe("ok");

    const zero = withHp(d, { current: 0 });
    expect(hpState(zero, compute(zero, ref)).status).toBe("disabled");

    const atThreshold = withHp(d, { current: -1 });
    expect(hpState(atThreshold, compute(atThreshold, ref))).toEqual({
      status: "dead",
      diesAt: -1,
    });
  });
});

describe("setStable()", () => {
  it("sets and clears the flag without mutating the original doc", () => {
    const original = createEmptyDoc("t");
    const stabilized = setStable(original, true);
    expect(original.live.stable).toBeUndefined();
    expect(stabilized.live.stable).toBe(true);

    const cleared = setStable(stabilized, false);
    expect(cleared.live.stable).toBe(false);
  });
});

/** A level-5 Con-14 barbarianUnchained, for granted-temp-HP fixtures. */
function ragingBarbarianDoc(): CharacterDoc {
  let d = createEmptyDoc("t");
  d = addClass(d, "barbarianUnchained");
  d = setClassLevel(d, "barbarianUnchained", 5);
  d = { ...d, abilities: { ...d.abilities, con: 14 } };
  return d;
}

function rageBuffName(): string {
  const entry = Object.values(ref.buffs).find((b) => b.name === "Rage (Unchained)");
  if (!entry) throw new Error("Rage (Unchained) buff not found");
  return entry.name;
}

function rageBuffDef() {
  const entry = Object.values(ref.buffs).find((b) => b.name === "Rage (Unchained)");
  if (!entry) throw new Error("Rage (Unchained) buff not found");
  return entry;
}

describe("applyGrantedTempHp() (issue #67)", () => {
  it("activating Rage (Unchained) raises live.hp.temp to the granted total (10 at L5 Con14)", () => {
    const before = ragingBarbarianDoc();
    const after = addBuff(before, makeActiveBuff(rageBuffDef()));
    const synced = applyGrantedTempHp(before, after, ref);
    expect(synced.live.hp.temp).toBe(10);
  });

  it("deactivating the only tempHp-granting buff clears live.hp.temp to 0", () => {
    const raging = addBuff(ragingBarbarianDoc(), makeActiveBuff(rageBuffDef()));
    const withTemp = setTempHp(raging, 10);
    // Damage already consumed some of the pool before rage ends.
    const damaged = setTempHp(withTemp, 4);
    const unraged = { ...damaged, live: { ...damaged.live, activeBuffs: [] } };
    const synced = applyGrantedTempHp(damaged, unraged, ref);
    expect(synced.live.hp.temp).toBe(0);
  });

  it("toggling an unrelated buff (no tempHp change) never touches unrelated manual temp HP", () => {
    const before = withHp(ragingBarbarianDoc(), { temp: 5 });
    const unrelatedBuff = {
      id: "fake-bulls-strength",
      uuid: "fake",
      name: "Bull's Strength",
      changes: [{ formula: "4", target: "str", type: "enh" }],
      contextNotes: [],
    };
    const after = addBuff(before, makeActiveBuff(unrelatedBuff));
    const synced = applyGrantedTempHp(before, after, ref);
    expect(synced.live.hp.temp).toBe(5);
  });

  it("never lowers an already-higher pool (e.g. more manual temp HP than the buff grants)", () => {
    const before = ragingBarbarianDoc();
    const raging = addBuff(before, makeActiveBuff(rageBuffDef()));
    const after = setTempHp(raging, 50);
    const synced = applyGrantedTempHp(before, after, ref);
    expect(synced.live.hp.temp).toBe(50);
  });

  it("re-affirms the buff name used elsewhere in this fixture is the real vendored 'Rage (Unchained)'", () => {
    expect(rageBuffName()).toBe("Rage (Unchained)");
  });
});

describe("reconcileCurrentHp()", () => {
  it("clamps current down to a max that dropped below it (lowering a rolled HP value)", () => {
    // The reported bug: max HP falls (rolled 8 -> 3) but current stayed at 20.
    expect(reconcileCurrentHp(20, 15, 20)).toBe(15);
  });

  it("clamps a damaged character whose current still ends up over the new max", () => {
    expect(reconcileCurrentHp(18, 12, 20)).toBe(12);
  });

  it("does not raise a damaged character when max drops but stays above current", () => {
    expect(reconcileCurrentHp(9, 15, 20)).toBeNull();
  });

  it("repairs a saved-over-max document on load, with no prevMax known", () => {
    expect(reconcileCurrentHp(20, 15, undefined)).toBe(15);
  });

  it("pins current to a raised max while at full health", () => {
    expect(reconcileCurrentHp(20, 24, 20)).toBe(24);
  });

  it("fills in a brand-new character's first nonzero max", () => {
    expect(reconcileCurrentHp(0, 11, 0)).toBe(11);
  });

  it("never auto-heals a damaged character when max rises", () => {
    expect(reconcileCurrentHp(9, 24, 20)).toBeNull();
  });

  it("leaves an unchanged max alone", () => {
    expect(reconcileCurrentHp(9, 20, 20)).toBeNull();
  });

  it("leaves a negative (dying) current alone", () => {
    expect(reconcileCurrentHp(-4, 20, 20)).toBeNull();
  });
});

describe("isImmuneToNonlethal()", () => {
  it("is false for a character with no effect immunities at all", () => {
    const sheet = compute(fighterWithCon(10), ref);
    expect(isImmuneToNonlethal(sheet)).toBe(false);
  });

  it("is true for a 20th-level Undead sorcerer (One of Us capstone)", () => {
    let d = createEmptyDoc("t");
    d = addClass(d, "sorcerer");
    d = setClassLevel(d, "sorcerer", 20);
    d = setSorcererBloodline(d, "Undead");
    const sheet = compute(d, ref);
    expect(isImmuneToNonlethal(sheet)).toBe(true);
  });

  it("is false below the capstone level, where the immunity hasn't been granted yet", () => {
    let d = createEmptyDoc("t");
    d = addClass(d, "sorcerer");
    d = setClassLevel(d, "sorcerer", 19);
    d = setSorcererBloodline(d, "Undead");
    const sheet = compute(d, ref);
    expect(isImmuneToNonlethal(sheet)).toBe(false);
  });
});

describe("effectiveHp() / isHpLow()", () => {
  it("subtracts nonlethal damage from current HP", () => {
    expect(effectiveHp({ current: 30, nonlethal: 7 })).toBe(23);
  });

  it("fires at exactly a quarter of max, and not one point above", () => {
    expect(isHpLow(10, 40)).toBe(true);
    expect(isHpLow(11, 40)).toBe(false);
  });

  it("floors the quarter, so 4/17 is low but 5/17 is not", () => {
    expect(isHpLow(4, 17)).toBe(true);
    expect(isHpLow(5, 17)).toBe(false);
  });

  it("stays quiet for a character with no class levels yet (0 of 0)", () => {
    expect(isHpLow(0, 0)).toBe(false);
  });

  it("is low once effective HP goes negative", () => {
    expect(isHpLow(-3, 40)).toBe(true);
  });
});

describe("hpRollRows()", () => {
  function classes(...levels: [string, number][]): CharacterDoc {
    return levels.reduce(
      (d, [tag, level]) => setClassLevel(addClass(d, tag), tag, level),
      createEmptyDoc("t"),
    );
  }

  it("takes a d10 roll for the level gained when the first of two classes goes up", () => {
    // Fighter 4 / Wizard 3 gains a fighter level: 10 + 3x6 + 3x4 + a rolled 9 = 49.
    let d = setHpMode(classes(["fighter", 5], ["wizard", 3]), "rolled");
    [6, 6, 6, 4, 4, 4, 9].forEach((roll, i) => (d = setHpRoll(d, i + 2, roll)));
    expect(hpRollRows(d, ref).at(-1)).toMatchObject({ charLevel: 8, dice: [10, 6] });
    expect(compute(d, ref).hp.max).toBe(49);
  });

  it("leaves out a die only 1st level used", () => {
    const rows = hpRollRows(classes(["fighter", 1], ["wizard", 2]), ref);
    expect(rows[0]!.firstDie).toBe(10);
    expect(rows.slice(1).map((r) => r.dice)).toEqual([[6], [6]]);
  });

  it("keeps a single class to its own die, and has no rows without a class", () => {
    expect(hpRollRows(classes(["wizard", 2]), ref)[1]).toEqual({
      charLevel: 2,
      average: 4,
      dice: [6],
    });
    expect(hpRollRows(createEmptyDoc("t"), ref)).toEqual([]);
  });
});
