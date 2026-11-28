import { describe, expect, it } from "bun:test";

import { compute } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";

import { addClass, createEmptyDoc, setClassLevel } from "../src/model/doc.js";
import {
  afflictedAbilityDisplay,
  abilityZeroWarnings,
  activeAbilityAfflictions,
  activeCreatureAfflictions,
  creatureAfflictionWarnings,
  getAbilityAffliction,
  getNegativeLevels,
  hasAnyAffliction,
  isDisabledByDamage,
  negLevelDeathWarning,
  restAbilityDamage,
  setAbilityAffliction,
  setCreatureAbilityAffliction,
  setNegativeLevels,
  totalNegativeLevels,
} from "../src/model/afflictions.js";

const ref = loadRefData();

function doc() {
  return createEmptyDoc("t");
}

/** A level-`level` fighter with the given ability scores, for derived-sheet tests. */
function fighterAt(
  level: number,
  abilities: Partial<Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>> = {},
) {
  let d = createEmptyDoc("t");
  d = addClass(d, "fighter");
  d = setClassLevel(d, "fighter", level);
  d = { ...d, abilities: { ...d.abilities, ...abilities } };
  return d;
}

describe("ability afflictions: get/set", () => {
  it("reads 0 when unset", () => {
    expect(getAbilityAffliction(doc(), "damage", "str")).toBe(0);
    expect(getAbilityAffliction(doc(), "drain", "con")).toBe(0);
    expect(getAbilityAffliction(doc(), "penalty", "wis")).toBe(0);
  });

  it("sets and reads back", () => {
    let d = doc();
    d = setAbilityAffliction(d, "damage", "str", 4);
    expect(getAbilityAffliction(d, "damage", "str")).toBe(4);
    expect(d.live.abilityDamage).toEqual({ str: 4 });
  });

  it("clamps negative values to 0", () => {
    const d = setAbilityAffliction(doc(), "drain", "con", -3);
    expect(getAbilityAffliction(d, "drain", "con")).toBe(0);
  });

  it("truncates fractional/NaN input", () => {
    expect(
      getAbilityAffliction(setAbilityAffliction(doc(), "penalty", "dex", 2.9), "penalty", "dex"),
    ).toBe(2);
    expect(
      getAbilityAffliction(setAbilityAffliction(doc(), "penalty", "dex", NaN), "penalty", "dex"),
    ).toBe(0);
  });

  it("setting to 0 removes the entry rather than storing an explicit 0", () => {
    let d = doc();
    d = setAbilityAffliction(d, "damage", "str", 3);
    d = setAbilityAffliction(d, "damage", "str", 0);
    expect(d.live.abilityDamage).toEqual({});
  });

  it("different kinds are independent", () => {
    let d = doc();
    d = setAbilityAffliction(d, "damage", "str", 2);
    d = setAbilityAffliction(d, "drain", "str", 1);
    d = setAbilityAffliction(d, "penalty", "str", 3);
    expect(getAbilityAffliction(d, "damage", "str")).toBe(2);
    expect(getAbilityAffliction(d, "drain", "str")).toBe(1);
    expect(getAbilityAffliction(d, "penalty", "str")).toBe(3);
  });

  it("does not mutate the original doc", () => {
    const original = doc();
    setAbilityAffliction(original, "damage", "str", 5);
    expect(getAbilityAffliction(original, "damage", "str")).toBe(0);
  });
});

describe("activeAbilityAfflictions()", () => {
  it("empty by default", () => {
    expect(activeAbilityAfflictions(doc())).toEqual([]);
  });

  it("lists every nonzero entry across all three kinds", () => {
    let d = doc();
    d = setAbilityAffliction(d, "damage", "con", 4);
    d = setAbilityAffliction(d, "drain", "dex", 2);
    const list = activeAbilityAfflictions(d);
    expect(list).toHaveLength(2);
    expect(list).toContainEqual({ ability: "con", kind: "damage", points: 4 });
    expect(list).toContainEqual({ ability: "dex", kind: "drain", points: 2 });
  });
});

describe("negative levels: get/set/total", () => {
  it("both 0 by default", () => {
    expect(getNegativeLevels(doc())).toEqual({ temporary: 0, permanent: 0 });
    expect(totalNegativeLevels(doc())).toBe(0);
  });

  it("sets temporary and permanent independently", () => {
    let d = doc();
    d = setNegativeLevels(d, "temporary", 2);
    d = setNegativeLevels(d, "permanent", 1);
    expect(getNegativeLevels(d)).toEqual({ temporary: 2, permanent: 1 });
    expect(totalNegativeLevels(d)).toBe(3);
  });

  it("clamps negative input to 0", () => {
    const d = setNegativeLevels(doc(), "temporary", -1);
    expect(getNegativeLevels(d).temporary).toBe(0);
  });
});

describe("hasAnyAffliction()", () => {
  it("false for a fresh doc", () => {
    expect(hasAnyAffliction(doc())).toBe(false);
  });

  it("true when an ability affliction is set", () => {
    expect(hasAnyAffliction(setAbilityAffliction(doc(), "damage", "str", 1))).toBe(true);
  });

  it("true when a negative level is set", () => {
    expect(hasAnyAffliction(setNegativeLevels(doc(), "permanent", 1))).toBe(true);
  });
});

describe("isDisabledByDamage()", () => {
  it("false with no damage", () => {
    const d = fighterAt(1, { con: 14 });
    const sheet = compute(d, ref);
    expect(isDisabledByDamage(d, sheet, "con")).toBe(false);
  });

  it("false when damage is below the current score", () => {
    let d = fighterAt(1, { con: 14 });
    d = setAbilityAffliction(d, "damage", "con", 4); // well below 14
    const sheet = compute(d, ref);
    expect(isDisabledByDamage(d, sheet, "con")).toBe(false);
  });

  it("true when damage reaches the current score", () => {
    let d = fighterAt(1, { con: 10 });
    d = setAbilityAffliction(d, "damage", "con", 10); // damage === score
    const sheet = compute(d, ref);
    expect(isDisabledByDamage(d, sheet, "con")).toBe(true);
  });

  it("true when damage exceeds the current score", () => {
    let d = fighterAt(1, { str: 8 });
    d = setAbilityAffliction(d, "damage", "str", 12); // exceeds 8
    const sheet = compute(d, ref);
    expect(isDisabledByDamage(d, sheet, "str")).toBe(true);
  });
});

describe("negLevelDeathWarning()", () => {
  it("false with no negative levels", () => {
    const d = fighterAt(5);
    const sheet = compute(d, ref);
    expect(negLevelDeathWarning(d, sheet)).toBe(false);
  });

  it("false when total negative levels are below character level", () => {
    let d = fighterAt(5);
    d = setNegativeLevels(d, "temporary", 2);
    const sheet = compute(d, ref);
    expect(negLevelDeathWarning(d, sheet)).toBe(false);
  });

  it("true when total negative levels reach character level", () => {
    let d = fighterAt(3);
    d = setNegativeLevels(d, "temporary", 2);
    d = setNegativeLevels(d, "permanent", 1);
    const sheet = compute(d, ref);
    expect(negLevelDeathWarning(d, sheet)).toBe(true);
  });

  it("true when total negative levels exceed character level", () => {
    let d = fighterAt(2);
    d = setNegativeLevels(d, "permanent", 5);
    const sheet = compute(d, ref);
    expect(negLevelDeathWarning(d, sheet)).toBe(true);
  });
});

describe("abilityZeroWarnings() (issue #31)", () => {
  it("empty with no afflictions", () => {
    const sheet = compute(fighterAt(1), ref);
    expect(abilityZeroWarnings(sheet)).toEqual([]);
  });

  it("Dex drained to 0 warns paralyzed", () => {
    let d = fighterAt(1, { dex: 10 });
    d = setAbilityAffliction(d, "drain", "dex", 10);
    const sheet = compute(d, ref);
    expect(sheet.abilities.dex.total).toBe(0);
    expect(abilityZeroWarnings(sheet)).toContainEqual({ ability: "dex", effect: "paralyzed" });
  });

  it("Str drained to 0 warns helpless", () => {
    let d = fighterAt(1, { str: 10 });
    d = setAbilityAffliction(d, "drain", "str", 10);
    const sheet = compute(d, ref);
    expect(abilityZeroWarnings(sheet)).toContainEqual({
      ability: "str",
      effect: "helpless (unable to move)",
    });
  });

  it("Con drained to 0 warns dead", () => {
    let d = fighterAt(1, { con: 10 });
    d = setAbilityAffliction(d, "drain", "con", 10);
    const sheet = compute(d, ref);
    expect(abilityZeroWarnings(sheet)).toContainEqual({ ability: "con", effect: "dead" });
  });

  it("Int/Wis/Cha drained to 0 warn unconscious", () => {
    let d = fighterAt(1, { int: 10, wis: 10, cha: 10 });
    d = setAbilityAffliction(d, "drain", "int", 10);
    d = setAbilityAffliction(d, "drain", "wis", 10);
    d = setAbilityAffliction(d, "drain", "cha", 10);
    const sheet = compute(d, ref);
    const warnings = abilityZeroWarnings(sheet);
    expect(warnings).toContainEqual({ ability: "int", effect: "unconscious" });
    expect(warnings).toContainEqual({ ability: "wis", effect: "unconscious" });
    expect(warnings).toContainEqual({ ability: "cha", effect: "unconscious" });
  });

  it("an ability at exactly 1 does not warn (boundary)", () => {
    let d = fighterAt(1, { con: 10 });
    d = setAbilityAffliction(d, "drain", "con", 9);
    const sheet = compute(d, ref);
    expect(sheet.abilities.con.total).toBe(1);
    expect(abilityZeroWarnings(sheet)).toEqual([]);
  });

  it("damage-reached-current-score and total-reduced-to-0 warnings can both fire for the same ability", () => {
    let d = fighterAt(1, { con: 10 });
    d = setAbilityAffliction(d, "damage", "con", 10); // damage === score, and drives the derived total to 0
    const sheet = compute(d, ref);
    expect(isDisabledByDamage(d, sheet, "con")).toBe(true);
    expect(abilityZeroWarnings(sheet)).toContainEqual({ ability: "con", effect: "dead" });
  });
});

describe("a tracked creature's own afflictions", () => {
  const withFamiliar = () => ({
    ...doc(),
    build: { ...doc().build, familiar: { speciesId: "cat", name: "Mortlach" } },
  });

  it("are kept apart from the character's", () => {
    const d = setCreatureAbilityAffliction(withFamiliar(), "familiar", "damage", "dex", 3);
    expect(activeCreatureAfflictions(d, "familiar")).toEqual([
      { ability: "dex", kind: "damage", points: 3 },
    ]);
    expect(activeAbilityAfflictions(d)).toEqual([]);
  });

  it("can't be set on a creature the character doesn't have", () => {
    const d = doc();
    expect(setCreatureAbilityAffliction(d, "eidolon", "damage", "str", 2)).toBe(d);
  });

  it("damage heals a point per day with the character's, leaving drain alone", () => {
    let d = setCreatureAbilityAffliction(withFamiliar(), "familiar", "damage", "dex", 2);
    d = setCreatureAbilityAffliction(d, "familiar", "drain", "con", 1);
    d = setAbilityAffliction(d, "damage", "str", 1);
    const rested = restAbilityDamage(d);
    expect(activeCreatureAfflictions(rested, "familiar")).toEqual([
      { ability: "dex", kind: "damage", points: 1 },
      { ability: "con", kind: "drain", points: 1 },
    ]);
    expect(activeAbilityAfflictions(rested)).toEqual([]);
  });

  it("warns when damage reaches the score or a score reaches 0", () => {
    // Dex 4 with 4 damage: the engine's derived score is 4 - 4 = 0.
    const d = setCreatureAbilityAffliction(withFamiliar(), "familiar", "damage", "dex", 4);
    const abilities = {
      str: { score: 3 },
      dex: { score: 0 },
      con: { score: 8 },
      int: { score: 6 },
      wis: { score: 12 },
      cha: { score: 7 },
    };
    expect(creatureAfflictionWarnings(d, "familiar", abilities)).toEqual({
      disabled: ["dex"],
      zero: [{ ability: "dex", effect: "paralyzed" }],
    });
  });
});

describe("afflictedAbilityDisplay()", () => {
  it("is absent for an ability with nothing on it", () => {
    expect(afflictedAbilityDisplay(doc().live, "dex", 18)).toBeUndefined();
  });

  it("flags a single point of damage even though the modifier hasn't moved", () => {
    const d = setAbilityAffliction(fighterAt(1, { dex: 18 }), "damage", "dex", 1);
    const sheet = compute(d, ref);
    expect(sheet.abilities.dex.mod).toBe(4);
    expect(afflictedAbilityDisplay(d.live, "dex", sheet.abilities.dex.total)).toEqual({
      score: 18,
      tags: ["1 damage"],
      detail: "1 Dexterity damage: no penalty until 2 points.",
    });
  });

  it("shows the rules score: damage and penalty leave it alone, drain lowers it", () => {
    let d = fighterAt(1, { dex: 18 });
    d = setAbilityAffliction(d, "damage", "dex", 3);
    d = setAbilityAffliction(d, "drain", "dex", 2);
    d = setAbilityAffliction(d, "penalty", "dex", 2);
    const sheet = compute(d, ref);
    // 18 - 2 drain = 16 (+3); -1 for damage, -1 for penalty = +1.
    expect(sheet.abilities.dex.mod).toBe(1);
    const shown = afflictedAbilityDisplay(d.live, "dex", sheet.abilities.dex.total)!;
    expect(shown.score).toBe(16);
    expect(shown.tags).toEqual(["3 damage", "2 drain", "2 penalty"]);
    expect(shown.detail).toBe(
      "3 Dexterity damage: −1 mod. 2 Dexterity drain: score −2. 2 Dexterity penalty: −1 mod.",
    );
  });
});
