/**
 * Named equipment sets (`model/equipmentSets.ts`): saving the current
 * equipped/readied choices, and applying one without touching anything but the
 * flags. Fixtures use the real vendored item slice via `loadRefData()`, so the
 * slot and buff checks run against the same data the app ships.
 */
import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import type { ActiveBuff, CharacterDoc } from "@pf1/schema";

import { makeActiveBuff } from "../src/model/buffs.js";
import {
  addCustomGearItem,
  addGearItem,
  addWeapon,
  createEmptyDoc,
  removeGear,
  setGearCharges,
  setGearEquipped,
  setGearQuantity,
  setWeaponStowed,
} from "../src/model/doc.js";
import {
  applyEquipmentSet,
  deleteEquipmentSet,
  equipmentSetMatches,
  equipmentSetSummary,
  equipmentSets,
  inspectEquipmentSet,
  planEquipmentSet,
  renameEquipmentSet,
  saveEquipmentSet,
  updateEquipmentSet,
} from "../src/model/equipmentSets.js";
import { characterExportJson } from "../src/model/exportCharacter.js";
import { parseImportedDoc } from "../src/model/importCharacter.js";

const ref = loadRefData();

const BOOTS_OF_SPEED = "mi:boots_of_speed"; // feet, 10 rounds of haste a day
const WINGED_BOOTS = "mi:winged_boots"; // feet, 3 uses of fly a day
const HAT_OF_DISGUISE = "mi:hat_of_disguise"; // head
const CIRCLET_OF_PERSUASION = "bw0YmbdvqRVx8C88"; // head
const CLOAK_OF_RESISTANCE = "MrxwYWWezbJTZLog"; // shoulders

function buffNamed(name: string): ActiveBuff {
  const buff = Object.values(ref.buffs).find((b) => b.name === name && b.subType === "spell");
  if (!buff) throw new Error(`${name} buff not vendored`);
  return makeActiveBuff(buff, { casterLevel: 10, remainingRounds: 7, instanceId: `buff-${name}` });
}

function setId(doc: CharacterDoc, name: string): string {
  const set = equipmentSets(doc).find((s) => s.name === name);
  if (!set) throw new Error(`set ${name} not saved`);
  return set.id;
}

describe("saveEquipmentSet", () => {
  it("stamps an instanceId on every carried row and records its state", () => {
    let d = createEmptyDoc("t");
    d = addGearItem(d, CLOAK_OF_RESISTANCE);
    d = addCustomGearItem(d, "Torch", {});
    d = setGearEquipped(d, 1, false);
    d = addWeapon(d, { name: "Longbow", attackAbility: "dex", category: "ranged" });
    d = saveEquipmentSet(d, ref, "Travel");

    const ids = d.build.gear.map((g) => g.instanceId);
    expect(ids.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(2);
    expect(d.build.weapons?.[0]?.instanceId).toBeTruthy();

    const set = equipmentSets(d)[0]!;
    expect(set.name).toBe("Travel");
    expect(set.entries).toEqual([
      { kind: "gear", instanceId: ids[0]!, on: true, label: "Cloak of Resistance +1" },
      { kind: "gear", instanceId: ids[1]!, on: false, label: "Torch" },
      { kind: "weapon", instanceId: d.build.weapons![0]!.instanceId!, on: true, label: "Longbow" },
    ]);
  });

  it("reuses an existing id, and a stacked add keeps the row it joined", () => {
    let d = addCustomGearItem(createEmptyDoc("t"), "Torch", {});
    d = saveEquipmentSet(d, ref, "Travel");
    const id = d.build.gear[0]!.instanceId;
    d = addCustomGearItem(d, "Torch", { stack: true });
    expect(d.build.gear).toHaveLength(1);
    expect(d.build.gear[0]!.instanceId).toBe(id);
    expect(d.build.gear[0]!.quantity).toBe(2);
  });

  it("ignores a blank name", () => {
    const d = createEmptyDoc("t");
    expect(saveEquipmentSet(d, ref, "  ")).toBe(d);
  });
});

describe("applyEquipmentSet", () => {
  it("is a no-op (same doc reference) when every row already matches", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = saveEquipmentSet(d, ref, "Travel");
    expect(applyEquipmentSet(d, ref, setId(d, "Travel"))).toBe(d);
  });

  it("patches only equipped flags, leaving charges and quantities alone", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = addCustomGearItem(d, "Wand", { charges: 50, quantity: 1 });
    d = setGearCharges(d, 1, 3);
    d = setGearEquipped(d, 1, false);
    d = saveEquipmentSet(d, ref, "Scout"); // cloak on, wand off at 47/50

    // Between save and swap: charges spent, quantity raised, cloak taken off.
    d = setGearCharges(d, 1, 12);
    d = setGearQuantity(d, 1, 4);
    d = setGearEquipped(d, 0, false);

    const applied = applyEquipmentSet(d, ref, setId(d, "Scout"));
    expect(applied.build.gear[0]!.equipped).toBe(true);
    expect(applied.build.gear[1]!.equipped).toBe(false);
    expect(applied.build.gear[1]!.chargesUsed).toBe(12);
    expect(applied.build.gear[1]!.quantity).toBe(4);
    expect(applied.live).toEqual(d.live);
  });

  it("resolves same-name copies by id, not by name", () => {
    let d = addCustomGearItem(createEmptyDoc("t"), "Torch", {});
    d = addCustomGearItem(d, "Torch", {});
    d = setGearEquipped(d, 0, false); // first off, second on
    d = saveEquipmentSet(d, ref, "Dark"); // first off, second on
    d = setGearEquipped(d, 0, true);
    d = setGearEquipped(d, 1, false);

    const applied = applyEquipmentSet(d, ref, setId(d, "Dark"));
    expect(applied.build.gear.map((g) => g.equipped)).toEqual([false, true]);
  });

  it("skips a sold or removed row and names it", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = addCustomGearItem(d, "Torch", {});
    d = setGearEquipped(d, 1, false);
    d = saveEquipmentSet(d, ref, "Travel");
    const cloakId = d.build.gear[0]!.instanceId!;
    d = removeGear(d, 0);

    const plan = planEquipmentSet(d, ref, equipmentSets(d)[0]!);
    expect(plan.skipped).toEqual([
      { kind: "gear", instanceId: cloakId, label: "Cloak of Resistance +1" },
    ]);
    // The torch is already where the set wants it, so applying changes nothing.
    expect(applyEquipmentSet(d, ref, setId(d, "Travel"))).toBe(d);
    expect(equipmentSetSummary(d, equipmentSets(d)[0]!)).toBe("2 items · 1 missing");
    expect(equipmentSetMatches(d, equipmentSets(d)[0]!)).toBe(true);
  });

  it("leaves items acquired after the save alone and flags the slot conflict", () => {
    let d = addGearItem(createEmptyDoc("t"), HAT_OF_DISGUISE);
    d = saveEquipmentSet(d, ref, "Disguise"); // hat on
    d = addGearItem(d, CIRCLET_OF_PERSUASION); // bought later, equipped

    const plan = planEquipmentSet(d, ref, equipmentSets(d)[0]!);
    expect(plan.changes).toEqual([]); // hat already on
    expect(plan.skipped).toEqual([]);
    expect(plan.conflicts).toEqual([
      { slot: "head", names: ["Hat of Disguise", "Circlet of Persuasion"] },
    ]);
    expect(plan.notes).toEqual(["1 item not in this set keeps its current state."]);

    // Applying keeps the newcomer equipped rather than silently unequipping it.
    const applied = applyEquipmentSet(d, ref, setId(d, "Disguise"));
    expect(applied.build.gear.map((g) => g.equipped)).toEqual([true, true]);
  });

  it("ends a round-metered buff when its item is switched off, keeping the pool", () => {
    let d = addGearItem(createEmptyDoc("t"), BOOTS_OF_SPEED);
    d = saveEquipmentSet(d, ref, "Combat"); // boots on
    d = setGearEquipped(d, 0, false);
    d = saveEquipmentSet(d, ref, "Travel"); // boots off
    d = setGearEquipped(d, 0, true);

    const poolId = `item:${BOOTS_OF_SPEED}`;
    d = {
      ...d,
      live: {
        ...d.live,
        activeBuffs: [{ ...buffNamed("Haste"), drainsPool: poolId }],
        resources: { [poolId]: { used: 3, max: 10 } },
      },
    };

    const plan = planEquipmentSet(
      d,
      ref,
      equipmentSets(d).find((s) => s.name === "Travel")!,
    );
    expect(plan.endedBuffs).toEqual([
      { instanceId: "buff-Haste", buff: "Haste", item: "Boots of Speed" },
    ]);
    expect(plan.candidate.live.activeBuffs).toEqual([]);
    // Spent rounds survive, so putting the boots back on resumes the budget.
    expect(plan.candidate.live.resources[poolId]).toEqual({ used: 3, max: 10 });
  });

  it("keeps a round-metered buff while another copy of the item stays equipped", () => {
    let d = addGearItem(createEmptyDoc("t"), BOOTS_OF_SPEED);
    d = addGearItem(d, BOOTS_OF_SPEED); // second copy shares the same daily pool
    d = saveEquipmentSet(d, ref, "Both");
    d = setGearEquipped(d, 1, false);
    d = saveEquipmentSet(d, ref, "One");
    d = setGearEquipped(d, 1, true);

    const poolId = `item:${BOOTS_OF_SPEED}`;
    const haste = { ...buffNamed("Haste"), drainsPool: poolId };
    d = { ...d, live: { ...d.live, activeBuffs: [haste] } };

    const plan = planEquipmentSet(
      d,
      ref,
      equipmentSets(d).find((s) => s.name === "One")!,
    );
    expect(plan.changes).toHaveLength(1); // the second copy goes off
    expect(plan.endedBuffs).toEqual([]);
    expect(plan.candidate.live.activeBuffs).toEqual([haste]);
  });

  it("ends a shared round-metered buff once when the last copy goes off", () => {
    let d = addGearItem(createEmptyDoc("t"), BOOTS_OF_SPEED);
    d = addGearItem(d, BOOTS_OF_SPEED);
    d = saveEquipmentSet(d, ref, "Both");
    d = setGearEquipped(d, 0, false);
    d = setGearEquipped(d, 1, false);
    d = saveEquipmentSet(d, ref, "Neither");
    d = setGearEquipped(d, 0, true);
    d = setGearEquipped(d, 1, true);

    const poolId = `item:${BOOTS_OF_SPEED}`;
    d = {
      ...d,
      live: {
        ...d.live,
        activeBuffs: [{ ...buffNamed("Haste"), drainsPool: poolId }],
        resources: { [poolId]: { used: 3, max: 10 } },
      },
    };

    const plan = planEquipmentSet(
      d,
      ref,
      equipmentSets(d).find((s) => s.name === "Neither")!,
    );
    expect(plan.changes).toHaveLength(2);
    expect(plan.endedBuffs).toEqual([
      { instanceId: "buff-Haste", buff: "Haste", item: "Boots of Speed" },
    ]);
    expect(plan.candidate.live.activeBuffs).toEqual([]);
    expect(plan.candidate.live.resources[poolId]).toEqual({ used: 3, max: 10 });
  });

  it("keeps a use-metered buff and says the set can't switch it off", () => {
    let d = addGearItem(createEmptyDoc("t"), WINGED_BOOTS);
    d = saveEquipmentSet(d, ref, "Travel"); // boots on
    d = setGearEquipped(d, 0, false);
    d = saveEquipmentSet(d, ref, "Walk"); // boots off
    d = setGearEquipped(d, 0, true);
    const fly = buffNamed("Fly");
    d = { ...d, live: { ...d.live, activeBuffs: [fly] } };

    const plan = planEquipmentSet(
      d,
      ref,
      equipmentSets(d).find((s) => s.name === "Walk")!,
    );
    expect(plan.endedBuffs).toEqual([]);
    expect(plan.candidate.live.activeBuffs).toEqual([fly]);
    expect(plan.notes).toEqual([
      "Fly stays on: Winged Boots is use-metered, so a set can't switch it off.",
    ]);
  });

  it("swaps weapon attack lines by stowing and readying them", () => {
    let d = addWeapon(createEmptyDoc("t"), {
      name: "Longbow",
      attackAbility: "dex",
      category: "ranged",
    });
    d = addWeapon(d, { name: "Longsword", attackAbility: "str", category: "melee" });
    d = setWeaponStowed(d, 1, true); // sword stowed, bow readied
    d = saveEquipmentSet(d, ref, "Ranged");
    d = setWeaponStowed(d, 0, true);
    d = setWeaponStowed(d, 1, false);
    d = saveEquipmentSet(d, ref, "Melee");

    const applied = applyEquipmentSet(d, ref, setId(d, "Ranged"));
    expect(applied.build.weapons?.[0]?.stowed).toBeUndefined();
    expect(applied.build.weapons?.[1]?.stowed).toBe(true);
    const melee = applyEquipmentSet(d, ref, setId(d, "Melee"));
    expect(melee.build.weapons?.[0]?.stowed).toBe(true);
    expect(melee.build.weapons?.[1]?.stowed).toBeUndefined();
  });
});

describe("set management", () => {
  it("matches exactly when the plan's candidate is the current doc", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = addCustomGearItem(d, "Torch", {});
    d = saveEquipmentSet(d, ref, "Travel");
    const set = equipmentSets(d)[0]!;
    expect(equipmentSetMatches(d, set)).toBe(true);
    expect(planEquipmentSet(d, ref, set).candidate).toBe(d);

    d = setGearEquipped(d, 1, false); // the torch is off, the set saved it on
    expect(equipmentSetMatches(d, set)).toBe(false);
    expect(planEquipmentSet(d, ref, set).candidate).not.toBe(d);
  });

  it("updates entries from the current choices, including rows added since", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = saveEquipmentSet(d, ref, "Travel");
    d = addCustomGearItem(d, "Torch", {});
    d = setGearEquipped(d, 0, false);

    d = updateEquipmentSet(d, ref, setId(d, "Travel"));
    const set = equipmentSets(d)[0]!;
    expect(set.entries.map((e) => e.label)).toEqual(["Cloak of Resistance +1", "Torch"]);
    expect(set.entries.map((e) => e.on)).toEqual([false, true]);
    // Updating again with nothing changed is a no-op.
    expect(updateEquipmentSet(d, ref, set.id)).toBe(d);
  });

  it("renames and deletes", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = saveEquipmentSet(d, ref, "Travel");
    const id = setId(d, "Travel");
    d = renameEquipmentSet(d, id, "  Road  ");
    expect(equipmentSets(d)[0]!.name).toBe("Road");
    expect(renameEquipmentSet(d, id, "Road")).toBe(d);
    d = deleteEquipmentSet(d, id);
    expect(equipmentSets(d)).toEqual([]);
    expect(d.build.equipmentSets).toBeUndefined();
    expect(deleteEquipmentSet(d, id)).toBe(d);
  });

  it("inspects saved state against the current one", () => {
    let d = addGearItem(createEmptyDoc("t"), CLOAK_OF_RESISTANCE);
    d = addCustomGearItem(d, "Torch", {});
    d = setGearEquipped(d, 1, false);
    d = saveEquipmentSet(d, ref, "Travel");
    d = setGearEquipped(d, 1, true);
    d = removeGear(d, 0);

    expect(inspectEquipmentSet(d, ref, equipmentSets(d)[0]!)).toEqual([
      { kind: "gear", on: true, label: "Cloak of Resistance +1", current: undefined },
      { kind: "gear", on: false, label: "Torch", current: true },
    ]);
  });
});

describe("export / import", () => {
  it("round-trips a set, and an old document without the field still loads", () => {
    let d = addGearItem(createEmptyDoc("old"), CLOAK_OF_RESISTANCE);
    d = saveEquipmentSet(d, ref, "Travel");
    const parsed = parseImportedDoc(JSON.parse(characterExportJson(d)));
    expect(parsed.build.equipmentSets).toEqual(d.build.equipmentSets);

    const old = createEmptyDoc("older");
    expect(
      parseImportedDoc(JSON.parse(characterExportJson(old))).build.equipmentSets,
    ).toBeUndefined();
  });
});
