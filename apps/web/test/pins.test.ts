import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import { compute, deriveResourcePools } from "@pf1/engine";
import type { CharacterDoc, WeaponInstance } from "@pf1/schema";

import {
  addCustomGearItem,
  addWeapon,
  createEmptyDoc,
  removeGear,
  removeWeapon,
} from "../src/model/doc.js";
import { toggleCondition } from "../src/model/conditions.js";
import { migrateDoc } from "../src/model/migrations.js";
import { isPinned, movePin, removePinAt, resolvePins, togglePin } from "../src/model/pins.js";
import { addManualPool, removePool } from "../src/model/resources.js";
import { spendItem, playItems } from "../src/model/playItems.js";
import { addSavedRoll, removeSavedRoll } from "../src/model/savedRolls.js";

const ref = loadRefData();

function resolve(doc: CharacterDoc) {
  const sheet = compute(doc, ref);
  return resolvePins(
    doc,
    sheet,
    ref,
    deriveResourcePools(doc, ref, sheet.abilities, sheet.abilityDCs),
  );
}

const mace = (name: string): WeaponInstance => ({ name, attackAbility: "str", damageDice: "1d8" });

describe("pins", () => {
  it("keeps identical potions distinct and follows the pinned row when an earlier one is removed", () => {
    let doc = createEmptyDoc("t");
    doc = addCustomGearItem(doc, "Potion of Cure Light Wounds", { price: 50, quantity: 3 });
    doc = addCustomGearItem(doc, "Potion of Cure Light Wounds", { price: 51, quantity: 1 });
    doc = togglePin(doc, { kind: "consumable", index: 1 }, "Potion of Cure Light Wounds");
    expect(isPinned(doc, { kind: "consumable", index: 1 })).toBe(true);
    expect(isPinned(doc, { kind: "consumable", index: 0 })).toBe(false);

    doc = removeGear(doc, 0);
    const r = resolve(doc)[0]!;
    expect(r.status).toBe("ok");
    expect(r.view?.kind === "consumable" && r.view.item.left).toBe(1);
  });

  it("goes depleted at zero and never spends another row; stale once the row is gone", () => {
    let doc = createEmptyDoc("t");
    doc = addCustomGearItem(doc, "Potion of Cure Light Wounds", { price: 50, quantity: 1 });
    doc = addCustomGearItem(doc, "Potion of Cure Light Wounds", { price: 51, quantity: 5 });
    doc = togglePin(doc, { kind: "consumable", index: 0 }, "Potion of Cure Light Wounds");
    const view = resolve(doc)[0]!.view;
    if (view?.kind !== "consumable") throw new Error("expected consumable");
    doc = spendItem(doc, view.item);
    expect(resolve(doc)[0]!.status).toBe("depleted");
    expect(playItems(doc, ref)[1]!.left).toBe(5);

    doc = removeGear(doc, 0);
    const [gone] = resolve(doc);
    expect(gone!.status).toBe("stale");
    expect(gone!.label).toBe("Potion of Cure Light Wounds");
  });

  it("pins one of two identical weapons and survives removal of the other", () => {
    let doc = createEmptyDoc("t");
    doc = addWeapon(doc, mace("Heavy Mace"));
    doc = addWeapon(doc, mace("Heavy Mace"));
    doc = togglePin(doc, { kind: "attack", index: 1 }, "Heavy Mace");
    doc = removeWeapon(doc, 0);
    const r = resolve(doc)[0]!;
    expect(r.status).toBe("ok");
    expect(r.view?.kind === "attack" && r.view.index).toBe(0);
    expect(resolve(removeWeapon(doc, 0))[0]!.status).toBe("stale");
  });

  it("goes stale when a manual pool or saved roll is removed, and unpinning drops the key", () => {
    let doc = addManualPool(createEmptyDoc("t"), "Boon uses", 2);
    doc = togglePin(doc, { kind: "resource", key: "Boon uses" }, "Boon uses");
    expect(resolve(doc)[0]!.status).toBe("ok");
    expect(resolve(removePool(doc, "Boon uses"))[0]!.status).toBe("stale");

    const off = togglePin(doc, { kind: "resource", key: "Boon uses" }, "Boon uses");
    expect(off.build.pins).toBeUndefined();

    let rolls = addSavedRoll(createEmptyDoc("t"), { kind: "custom" }, "Bookmark");
    const id = rolls.build.savedRolls![0]!.id;
    rolls = togglePin(rolls, { kind: "roll", id }, "Bookmark");
    expect(resolve(rolls)[0]!.status).toBe("ok");
    expect(resolve(removeSavedRoll(rolls, id))[0]!.status).toBe("stale");
  });

  it("reorders, removes, and round-trips through JSON and migration", () => {
    let doc = createEmptyDoc("t");
    doc = togglePin(doc, { kind: "skill", skillId: "per" }, "Perception");
    doc = togglePin(doc, { kind: "skill", skillId: "ste" }, "Stealth");
    doc = movePin(doc, 1, -1);
    expect(doc.build.pins!.map((p) => p.kind === "skill" && p.skillId)).toEqual(["ste", "per"]);
    expect(movePin(doc, 0, -1)).toBe(doc);

    const reloaded = migrateDoc(JSON.parse(JSON.stringify(doc)) as CharacterDoc);
    expect(reloaded.build.pins).toEqual(doc.build.pins);
    expect(removePinAt(doc, 0).build.pins).toHaveLength(1);

    const old = createEmptyDoc("old");
    expect("pins" in old.build).toBe(false);
    expect(resolve(old)).toEqual([]);
  });

  it("re-resolves skills live, so a total change shows in the pin", () => {
    let doc = togglePin(createEmptyDoc("t"), { kind: "skill", skillId: "per" }, "Perception");
    const before = resolve(doc)[0]!.view;
    doc = toggleCondition(doc, "shaken");
    const after = resolve(doc)[0]!.view;
    if (before?.kind !== "skill" || after?.kind !== "skill") throw new Error("expected skills");
    // Shaken: -2 on skill checks (CRB, Conditions).
    expect(after.skill.total - before.skill.total).toBe(-2);
  });
});
