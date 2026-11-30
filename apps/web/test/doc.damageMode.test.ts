/**
 * The per-weapon lethal/nonlethal switch: `toggleDamageMode` flips a weapon
 * name in and out of `live.damageModeSwitched`, a removed or renamed weapon
 * takes its switch with it, and a sap picked from the catalog arrives flagged
 * nonlethal.
 */
import { describe, expect, it } from "bun:test";

import type { CharacterDoc, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";
import { compute } from "@pf1/engine";

import {
  addWeapon,
  addWeaponFromRef,
  createEmptyDoc,
  reconcileWeaponSnapshots,
  removeWeapon,
  replaceWeapon,
  toggleDamageMode,
} from "../src/model/doc.js";

const ref = loadRefData();

const LONGSWORD: WeaponInstance = {
  name: "Longsword",
  attackAbility: "str",
  damageDice: "1d8",
  group: "longsword",
  category: "melee",
};

const withLongsword = (): CharacterDoc => addWeapon(createEmptyDoc("t"), LONGSWORD);

describe("toggleDamageMode()", () => {
  it("switches a weapon on, then back off, dropping the empty list", () => {
    const on = toggleDamageMode(withLongsword(), "Longsword");
    expect(on.live.damageModeSwitched).toEqual(["Longsword"]);
    const off = toggleDamageMode(on, "Longsword");
    expect(off.live.damageModeSwitched).toBeUndefined();
    expect("damageModeSwitched" in off.live).toBe(false);
  });

  it("ignores a name no weapon carries", () => {
    const d = withLongsword();
    expect(toggleDamageMode(d, "Sap")).toBe(d);
  });

  it("does not mutate its input", () => {
    const d = withLongsword();
    toggleDamageMode(d, "Longsword");
    expect(d.live.damageModeSwitched).toBeUndefined();
  });

  it("feeds the engine: the switched line takes -4 and reads nonlethal", () => {
    const d = toggleDamageMode(withLongsword(), "Longsword");
    const before = compute(withLongsword(), ref).attacks[0]!;
    const after = compute(d, ref).attacks[0]!;
    expect(after.nonlethal).toBe(true);
    expect(after.attack.total).toBe(before.attack.total - 4);
  });

  it("is dropped when the weapon is removed or renamed", () => {
    const on = toggleDamageMode(withLongsword(), "Longsword");
    expect(removeWeapon(on, 0).live.damageModeSwitched).toBeUndefined();
    const renamed = replaceWeapon(on, 0, { ...LONGSWORD, name: "Longsword +1" });
    expect(renamed.live.damageModeSwitched).toBeUndefined();
  });

  it("is kept when an edit leaves the name alone", () => {
    const on = toggleDamageMode(withLongsword(), "Longsword");
    const edited = replaceWeapon(on, 0, { ...LONGSWORD, masterwork: true });
    expect(edited.live.damageModeSwitched).toEqual(["Longsword"]);
  });
});

describe("catalog nonlethal weapons", () => {
  const sap = Object.values(ref.weapons).find((w) => w.name === "Sap")!;

  it("snapshots the flag when a sap is picked", () => {
    const d = addWeaponFromRef(createEmptyDoc("t"), sap);
    expect(d.build.weapons![0]!.nonlethal).toBe(true);
  });

  it("does not flag a lethal weapon", () => {
    const longsword = Object.values(ref.weapons).find((w) => w.name === "Longsword")!;
    const d = addWeaponFromRef(createEmptyDoc("t"), longsword);
    expect(d.build.weapons![0]!.nonlethal).toBeUndefined();
  });

  it("backfills a sap saved before the flag existed, but not an explicit lethal override", () => {
    const old = addWeapon(createEmptyDoc("t"), {
      name: "Sap",
      weaponId: sap.id,
      attackAbility: "str",
    });
    expect(reconcileWeaponSnapshots(old, ref).build.weapons![0]!.nonlethal).toBe(true);
    const lethal = addWeapon(createEmptyDoc("t"), {
      name: "Sap",
      weaponId: sap.id,
      attackAbility: "str",
      nonlethal: false,
    });
    expect(reconcileWeaponSnapshots(lethal, ref).build.weapons![0]!.nonlethal).toBe(false);
  });
});
