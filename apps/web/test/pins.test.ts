import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import { compute, deriveResourcePools } from "@pf1/engine";
import type { CharacterDoc, WeaponInstance } from "@pf1/schema";

import {
  addClass,
  addCustomGearItem,
  addWeapon,
  createEmptyDoc,
  removeGear,
  removeWeapon,
  setClassLevel,
  setWeaponStowed,
  setWitchPatron,
  toggleFeat,
} from "../src/model/doc.js";
import { toggleCondition } from "../src/model/conditions.js";
import { freeMetamagicSpendMessage, spendFreeMetamagic } from "../src/model/freeMetamagic.js";
import { migrateDoc } from "../src/model/migrations.js";
import {
  isPinned,
  movePinRelative,
  pinnedFreePlan,
  removePinAt,
  resolvePins,
  togglePin,
  type ResolvedSpellPin,
} from "../src/model/pins.js";
import {
  prepareDomainSpell,
  prepareSpell,
  removePreparedAt,
  setExpendedAt,
} from "../src/model/preparedSpells.js";
import { addManualPool, removePool } from "../src/model/resources.js";
import { spendItem, playItems } from "../src/model/playItems.js";
import { addSavedRoll, removeSavedRoll } from "../src/model/savedRolls.js";
import { recordPatronDamage } from "../src/model/witchPatronDrawbacks.js";

const ref = loadRefData();

// Real ids from the vendored slice: Cure Light Wounds and Magic Weapon.
const clw = "xoc3vhg3btmfjauq";
const mw = "cvv6oimqks9n62vy";

function resolve(doc: CharacterDoc) {
  const sheet = compute(doc, ref);
  return resolvePins(
    doc,
    sheet,
    ref,
    deriveResourcePools(doc, ref, sheet.abilities, sheet.abilityDCs),
  );
}

/** The resolved spell view of a doc's first pin, or undefined when it isn't one. */
function spellView(doc: CharacterDoc): ResolvedSpellPin | undefined {
  const view = resolve(doc)[0]!.view;
  return view?.kind === "spell" ? view.view : undefined;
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

  it("removes and round-trips through JSON and migration", () => {
    let doc = createEmptyDoc("t");
    doc = togglePin(doc, { kind: "skill", skillId: "per" }, "Perception");
    doc = togglePin(doc, { kind: "skill", skillId: "ste" }, "Stealth");
    const reloaded = migrateDoc(JSON.parse(JSON.stringify(doc)) as CharacterDoc);
    expect(reloaded.build.pins).toEqual(doc.build.pins);
    expect(removePinAt(doc, 0).build.pins).toHaveLength(1);

    const old = createEmptyDoc("old");
    expect("pins" in old.build).toBe(false);
    expect(resolve(old)).toEqual([]);
  });

  it("moves across a hidden stowed pin, so the visible order actually changes", () => {
    let doc = createEmptyDoc("t");
    doc = addWeapon(doc, { name: "Longsword", attackAbility: "str", category: "melee" });
    doc = togglePin(doc, { kind: "skill", skillId: "per" }, "Perception");
    doc = togglePin(doc, { kind: "attack", index: 0 }, "Longsword");
    doc = togglePin(doc, { kind: "skill", skillId: "ste" }, "Stealth");
    // Stored order: Perception, Longsword (stowed, hidden), Stealth.
    doc = setWeaponStowed(doc, 0, true);
    const visible = resolve(doc).flatMap((p, i) => (p.status === "stowed" ? [] : [i]));

    const moved = movePinRelative(doc, 0, 1, visible);
    const labels = moved.build.pins!.map((p) =>
      p.kind === "skill" ? p.skillId : p.kind === "attack" ? "attack" : p.kind,
    );
    expect(labels).toEqual(["ste", "attack", "per"]);
    // The first visible row cannot move any higher.
    expect(movePinRelative(moved, 0, -1, visible)).toBe(moved);
  });

  it("hides a saved-roll pin while its weapon is stowed, keeping the roll", () => {
    let doc = addWeapon(createEmptyDoc("t"), {
      name: "Longsword",
      attackAbility: "str",
      category: "melee",
    });
    doc = addSavedRoll(doc, { kind: "weapon", weaponName: "Longsword" }, "Sword");
    const id = doc.build.savedRolls![0]!.id;
    doc = togglePin(doc, { kind: "roll", id }, "Sword");
    expect(resolve(doc)[0]!.status).toBe("ok");

    doc = setWeaponStowed(doc, 0, true);
    expect(resolve(doc)[0]!.status).toBe("stowed");
    expect(doc.build.pins).toHaveLength(1);
    expect(doc.build.savedRolls).toHaveLength(1);

    doc = setWeaponStowed(doc, 0, false);
    expect(resolve(doc)[0]!.status).toBe("ok");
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
  it("resolves a spell pin through the prepared group: ok, depleted, stale", () => {
    // Cure Light Wounds twice, one copy already cast (CRB cleric list).
    let doc = addClass(createEmptyDoc("t"), "cleric");
    doc = prepareSpell(doc, clw);
    doc = prepareSpell(doc, clw);
    doc = setExpendedAt(doc, 0, true);
    doc = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "" } },
      "Cure Light Wounds",
    );

    const first = resolve(doc)[0]!;
    expect(first.status).toBe("ok");
    expect(first.label).toBe("Cure Light Wounds");
    const view = spellView(doc)!;
    expect(view.ready).toBe(1);
    expect(view.next).toBe(1);

    // A second cast drains the pin to depleted; the count and cast index
    // follow the group, never a spent copy.
    doc = setExpendedAt(doc, view.next!, true);
    const spent = resolve(doc)[0]!;
    expect(spent.status).toBe("depleted");
    expect(spellView(doc)!.next).toBeUndefined();
    expect(spellView(doc)!.ready).toBe(0);

    // Removing the last prepared copy leaves the pin stale but removable.
    doc = removePreparedAt(doc, 0);
    doc = removePreparedAt(doc, 0);
    const gone = resolve(doc)[0]!;
    expect(gone.status).toBe("stale");
    expect(gone.label).toBe("Cure Light Wounds");
    const unpinned = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "" } },
      "Cure Light Wounds",
    );
    expect(unpinned.build.pins).toBeUndefined();
  });

  it("normalizes a legacy flat spell pin at read time and writes the new shape", () => {
    let doc = addClass(createEmptyDoc("t"), "cleric");
    doc = prepareSpell(doc, clw);
    // A hand-edited doc carrying the earlier flat spell-pin shape.
    doc = {
      ...doc,
      build: {
        ...doc.build,
        pins: [
          {
            kind: "spell",
            spellId: clw,
            slotKind: "normal",
            label: "old shape",
          },
        ],
      },
    } as unknown as CharacterDoc;
    const [r] = resolve(doc);
    expect(r!.status).toBe("ok");
    expect(r!.label).toBe("Cure Light Wounds");

    // Unpinning matches the legacy pin through normalization; re-pinning
    // writes the variant shape.
    const off = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "" } },
      "Cure Light Wounds",
    );
    expect(off.build.pins).toBeUndefined();
    const on = togglePin(
      off,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "" } },
      "Cure Light Wounds",
    );
    expect(on.build.pins).toEqual([
      {
        kind: "spell",
        variant: { kind: "normal", spellId: clw, metamagic: "" },
        label: "Cure Light Wounds",
      },
    ]);
  });

  it("a domain pin matches only the domain copy of the same spell", () => {
    let doc = addClass(createEmptyDoc("t"), "cleric");
    doc = prepareSpell(doc, mw);
    doc = prepareDomainSpell(doc, mw);
    doc = togglePin(
      doc,
      { kind: "spell", variant: { kind: "domain", spellId: mw, metamagic: "" } },
      "Magic Weapon",
    );

    const view = spellView(doc)!;
    expect(view.ready).toBe(1);
    // The domain pin's cast spends the domain copy (index 1), not the
    // normal-slot copy.
    expect(view.next).toBe(1);

    // A normal-slot pin of the same spell is a different pin entirely.
    expect(
      isPinned(doc, {
        kind: "spell",
        variant: { kind: "normal", spellId: mw, metamagic: "" },
      }),
    ).toBe(false);
  });

  it("a metamagic variant pin matches only the modified copies", () => {
    let doc = addClass(createEmptyDoc("t"), "cleric");
    doc = prepareSpell(doc, clw);
    doc = prepareSpell(doc, clw, undefined, [{ slug: "empower-spell" }]);
    doc = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "empower-spell" } },
      "Cure Light Wounds (Empower Spell)",
    );

    const first = resolve(doc)[0]!;
    // The strip label names the metamagic so two pins of one spell stay apart.
    expect(first.label).toBe("Cure Light Wounds (Empower Spell)");
    const view = spellView(doc)!;
    expect(view.ready).toBe(1);
    // Only the empowered copy (index 1) is this pin's to spend.
    expect(view.next).toBe(1);
    expect(view.metamagicLabel).toContain("Empower Spell");

    doc = setExpendedAt(doc, 1, true);
    expect(resolve(doc)[0]!.status).toBe("depleted");
    // The plain copy is untouched: the variant pin never spends a neighbour.
    const plainLeft = doc.live.spells!.prepared.filter(
      (p) =>
        p.spellId === clw &&
        !p.expended &&
        (p.kind ?? "normal") === "normal" &&
        !(p.metamagic ?? []).length,
    ).length;
    expect(plainLeft).toBe(1);
  });

  // CRB Metamagic Mastery (universalist 8th): 1 use, plus 1 per slot level the
  // feat adds, so Empower Spell (+2) costs 2.
  it("a pinned cast spends the free metamagic armed for it, as the Cast row does", () => {
    let doc = setClassLevel(addClass(createEmptyDoc("t"), "wizard"), "wizard", 12);
    const empower = Object.entries(ref.feats).find(([, f]) => f.name === "Empower Spell")![0];
    doc = toggleFeat(doc, empower);
    doc = prepareSpell(doc, mw, undefined, [{ slug: "empower-spell" }]);
    doc = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: mw, metamagic: "empower-spell" } },
      "Magic Weapon (Empower Spell)",
    );
    const sheet = compute(doc, ref);
    const pools = deriveResourcePools(doc, ref, sheet.abilities, sheet.abilityDCs);
    const view = spellView(doc)!;

    const unarmed = pinnedFreePlan(doc, sheet, ref, pools, view, () => false);
    expect(freeMetamagicSpendMessage(unarmed)).toBeNull();
    const armed = pinnedFreePlan(doc, sheet, ref, pools, view, () => true);
    expect(freeMetamagicSpendMessage(armed)).toBe("Spent 2 uses of Metamagic Mastery");
    const cast = spendFreeMetamagic(setExpendedAt(doc, view.next!, true), pools, armed);
    const mastery = Object.entries(cast.live.resources ?? {}).find(([, r]) => r.used > 0);
    expect(mastery?.[1].used).toBe(2);
  });

  // Infernal Contract: no spells until the patron's sacrifice is paid each day.
  it("offers no pinned cast while the caster's patron blocks casting", () => {
    let doc = setWitchPatron(addClass(createEmptyDoc("t"), "witch"), "infernal_contract");
    doc = prepareSpell(doc, clw);
    doc = togglePin(
      doc,
      { kind: "spell", variant: { kind: "normal", spellId: clw, metamagic: "" } },
      "Cure Light Wounds",
    );
    expect(spellView(doc)!.blocked).toContain("sacrifice");
    expect(spellView(recordPatronDamage(doc, ref, 4))!.blocked).toBeUndefined();
  });
});
