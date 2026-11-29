/**
 * Unit tests for the Sohei Weapon Training group pick addition to model/doc.ts:
 * `setSoheiWeaponTrainingGroup`. Mirrors `doc.weaponTrainingGroup.test.ts`'s
 * pattern for the free-choice-tag setters.
 */
import { describe, expect, it } from "bun:test";

import { createEmptyDoc, setSoheiWeaponTrainingGroup } from "../src/model/doc.js";

function doc() {
  return createEmptyDoc("t");
}

describe("setSoheiWeaponTrainingGroup()", () => {
  it("sets tier 0 (6th level)", () => {
    expect(
      setSoheiWeaponTrainingGroup(doc(), 0, "polearms").build.soheiWeaponTrainingGroups,
    ).toEqual(["polearms"]);
  });

  it("sets a later tier, filling earlier ones with empty placeholders", () => {
    const d = setSoheiWeaponTrainingGroup(doc(), 2, "spears");
    expect(d.build.soheiWeaponTrainingGroups).toEqual(["", "", "spears"]);
  });

  it("trims surrounding whitespace", () => {
    expect(
      setSoheiWeaponTrainingGroup(doc(), 0, "  bows  ").build.soheiWeaponTrainingGroups,
    ).toEqual(["bows"]);
  });

  it("clearing the only/last tier drops the whole array", () => {
    const withPick = setSoheiWeaponTrainingGroup(doc(), 0, "bows");
    expect(
      setSoheiWeaponTrainingGroup(withPick, 0, null).build.soheiWeaponTrainingGroups,
    ).toBeUndefined();
  });

  it("clearing a middle tier leaves an empty placeholder, not a hole", () => {
    const withTwo = setSoheiWeaponTrainingGroup(
      setSoheiWeaponTrainingGroup(doc(), 0, "bows"),
      1,
      "thrown",
    );
    const cleared = setSoheiWeaponTrainingGroup(withTwo, 0, null);
    expect(cleared.build.soheiWeaponTrainingGroups).toEqual(["", "thrown"]);
  });

  it("clearing a blank/whitespace-only group also counts as clearing", () => {
    const withPick = setSoheiWeaponTrainingGroup(doc(), 0, "bows");
    expect(
      setSoheiWeaponTrainingGroup(withPick, 0, "   ").build.soheiWeaponTrainingGroups,
    ).toBeUndefined();
  });

  it("out-of-range tierIndex is a no-op", () => {
    expect(
      setSoheiWeaponTrainingGroup(doc(), -1, "bows").build.soheiWeaponTrainingGroups,
    ).toBeUndefined();
    expect(
      setSoheiWeaponTrainingGroup(doc(), 3, "bows").build.soheiWeaponTrainingGroups,
    ).toBeUndefined();
  });

  it("setting multiple tiers independently accumulates them", () => {
    const d = setSoheiWeaponTrainingGroup(
      setSoheiWeaponTrainingGroup(setSoheiWeaponTrainingGroup(doc(), 0, "bows"), 1, "crossbows"),
      2,
      "spears",
    );
    expect(d.build.soheiWeaponTrainingGroups).toEqual(["bows", "crossbows", "spears"]);
  });

  it("a fresh document has no groups set", () => {
    expect(doc().build.soheiWeaponTrainingGroups).toBeUndefined();
  });
});
