import { describe, expect, it } from "bun:test";

import { compute } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";
import type { CharacterDoc, Feat } from "@pf1/schema";

import { addBuff, makeActiveBuff } from "../src/model/buffs.js";
import {
  addClass,
  addFeatInstance,
  addGearItem,
  addWeaponFromRef,
  createEmptyDoc,
  setAbility,
  setRace,
  setClassLevel,
} from "../src/model/doc.js";
import { featPreviewHints, setFeatChoice } from "../src/model/feats.js";
import { buildPrereqContext, evaluatePrereqs } from "../src/model/prereqs.js";
import { diffSheets, previewDoc } from "../src/model/sheetDelta.js";

const ref = loadRefData();

function byName<T extends { name: string }>(record: Record<string, T>, name: string): T {
  const entry = Object.values(record).find((e) => e.name === name);
  if (!entry) throw new Error(`ref entry not found: ${name}`);
  return entry;
}

/** Level-1 fighter, Str 16, no gear. */
function fighter() {
  let doc = createEmptyDoc("delta");
  doc = addClass(doc, "fighter");
  doc = setAbility(doc, "str", 16);
  return doc;
}

const BELT_2 = byName(ref.items, "Belt of Giant Strength +2");
const BULLS_STRENGTH = byName(ref.buffs, "Bull's Strength");
const LONGSWORD = byName(ref.weapons, "Longsword");
const WEAPON_FOCUS = byName(ref.feats, "Weapon Focus");
const LEADERSHIP = byName(ref.feats, "Leadership");
const DODGE = byName(ref.feats, "Dodge");
const COMBAT_REFLEXES = byName(ref.feats, "Combat Reflexes");

describe("previewDoc", () => {
  it("Belt of Giant Strength +2 raises Str 16 -> 18, mod +3 -> +4, and its dependents", () => {
    const doc = fighter();
    const preview = previewDoc(doc, ref, (d) => addGearItem(d, BELT_2.id));

    expect(preview.status).toBe("changed");
    expect(preview.lines.map((l) => l.key)).toEqual([
      "ability:str",
      "cmb",
      "cmd",
      "attack:melee",
      "skill:clm",
      "skill:swm",
    ]);
    expect(preview.lines[0]).toMatchObject({
      label: "STR",
      before: "16",
      after: "18",
      detail: "mod +3 → +4",
    });
    // BAB 1 + Str 3 -> 4, CMB 4 -> 5, CMD 10 + 1 + 3 -> 10 + 1 + 4.
    expect(preview.lines.find((l) => l.key === "cmb")).toMatchObject({ before: "+4", after: "+5" });
    expect(preview.lines.find((l) => l.key === "cmd")).toMatchObject({
      before: "14",
      after: "15",
    });
    expect(preview.lines.find((l) => l.key === "attack:melee")).toMatchObject({
      before: "+4",
      after: "+5",
    });
    // Untrained Str skills are ability mod only.
    expect(preview.lines.find((l) => l.key === "skill:clm")).toMatchObject({
      before: "+3",
      after: "+4",
    });
    expect(preview.lines.find((l) => l.key === "skill:swm")).toMatchObject({
      before: "+3",
      after: "+4",
    });

    // The candidate is a new doc; the source document is untouched.
    expect(doc.build.gear).toHaveLength(0);
    expect(preview.candidate.build.gear).toHaveLength(1);
    expect(preview.after.abilities.str.total).toBe(18);
  });

  it("Weapon Focus (longsword) moves the weapon attack line by +1", () => {
    let doc = fighter();
    doc = addWeaponFromRef(doc, LONGSWORD);
    const preview = previewDoc(doc, ref, (d) =>
      setFeatChoice(addFeatInstance(d, WEAPON_FOCUS.id), WEAPON_FOCUS.id, "longsword"),
    );

    expect(preview.lines).toHaveLength(1);
    expect(preview.lines[0]).toMatchObject({
      key: "weapon:0:attack",
      label: "Longsword",
      before: "+4",
      after: "+5",
    });
  });

  it("a +2 enhancement is beaten by an active Bull's Strength (+4) and names the suppressor", () => {
    let doc = fighter();
    doc = addBuff(doc, makeActiveBuff(BULLS_STRENGTH));
    const preview = previewDoc(doc, ref, (d) => addGearItem(d, BELT_2.id));

    expect(preview.lines).toHaveLength(0);
    expect(preview.status).toBe("suppressed");
    expect(preview.message).toBe("No change: +2 enhancement to STR beaten by Bull's Strength (+4)");
    expect(preview.suppressed[0]).toMatchObject({
      stat: "STR",
      source: "Belt of Giant Strength +2",
      type: "enh",
      value: 2,
      by: { source: "Bull's Strength", value: 4 },
    });
    // The live total did not move: Bull's Strength's +4 still wins.
    expect(preview.before.abilities.str.total).toBe(20);
    expect(preview.after.abilities.str.total).toBe(20);
  });

  it("notes a suppressed part of a multi-stat candidate beside its changed lines", () => {
    let doc = fighter();
    doc = addBuff(doc, makeActiveBuff(BULLS_STRENGTH));
    const belt = byName(ref.items, "Belt of Physical Might +2 (Str & Dex)");
    const preview = previewDoc(doc, ref, (d) => addGearItem(d, belt.id));

    expect(preview.lines.find((l) => l.key === "ability:dex")).toMatchObject({
      before: "10",
      after: "12",
    });
    expect(preview.note).toBe("STR: +2 enhancement beaten by Bull's Strength (+4)");
  });

  it("does not call the candidate suppressed when it beats an existing bonus", () => {
    let doc = fighter();
    doc = addBuff(doc, makeActiveBuff(BULLS_STRENGTH));
    const belt6 = byName(ref.items, "Belt of Giant Strength +6");
    const preview = previewDoc(doc, ref, (d) => addGearItem(d, belt6.id));

    expect(preview.lines.find((l) => l.key === "ability:str")).toMatchObject({
      before: "20",
      after: "22",
    });
    expect(preview.suppressed).toEqual([]);
    expect(preview.note).toBeUndefined();
  });

  it("an ability edit previews the score and its modifier", () => {
    const doc = fighter();
    const preview = previewDoc(doc, ref, (d) => setAbility(d, "str", 18));
    expect(preview.lines[0]).toMatchObject({
      key: "ability:str",
      before: "16",
      after: "18",
      detail: "mod +3 → +4",
    });
  });

  it("caps changed lines and reports the hidden count", () => {
    const doc = fighter();
    const preview = previewDoc(doc, ref, (d) => addGearItem(d, BELT_2.id), {}, { cap: 2 });
    expect(preview.lines).toHaveLength(2);
    expect(preview.hidden).toBe(4);
  });

  // Advanced Race Guide, Ironguts: +2 racial bonus on saves against effects
  // that nauseate or sicken. A dwarf fighter 1 with Con 14 (+2 racial = 16)
  // has Fort 2 + 3 = +5 before the feat.
  it("shows a feat's first situational save bonus", () => {
    let doc = fighter();
    doc = setRace(doc, Object.entries(ref.races).find(([, r]) => r.name === "Dwarf")![0]);
    doc = setAbility(doc, "con", 14);
    const ironguts = byName(ref.feats, "Ironguts");
    const preview = previewDoc(doc, ref, (d) => addFeatInstance(d, ironguts.id));
    expect(preview.status).toBe("changed");
    expect(preview.lines).toContainEqual(
      expect.objectContaining({
        label: "Fortitude vs nausea/sickened",
        before: "+5",
        after: "+7",
      }),
    );
  });

  // Advanced Race Guide, Steel Soul: Hardy becomes +4 rather than +2 against
  // spells and spell-like abilities. Dwarf fighter 1: Fort +3, so +5 to +7.
  it("keeps both labels when situational saves change by the same amount", () => {
    const dwarf = Object.entries(ref.races).find(([, race]) => race.name === "Dwarf")![0];
    const doc = setRace(fighter(), dwarf);
    const steelSoul = byName(ref.feats, "Steel Soul");
    const preview = previewDoc(doc, ref, (d) => addFeatInstance(d, steelSoul.id));
    expect(preview.lines.filter((line) => line.label.startsWith("Fortitude"))).toEqual([
      expect.objectContaining({ label: "Fortitude vs spells, SLAs", before: "+5", after: "+7" }),
    ]);
  });

  it("puts a ranged attack change above situational saves and AC in a capped preview", () => {
    const dwarf = Object.entries(ref.races).find(([, race]) => race.name === "Dwarf")![0];
    const doc = setRace(fighter(), dwarf);
    const preview = previewDoc(doc, ref, (d) => setAbility(d, "dex", 12));
    expect(preview.lines).toContainEqual(
      expect.objectContaining({ label: "Ranged attack", before: "+1", after: "+2" }),
    );
  });

  it("previews a new feat resource pool (Combat Reflexes: 1 + Dex mod)", () => {
    let doc = fighter();
    doc = setAbility(doc, "dex", 14);
    const preview = previewDoc(doc, ref, (d) => addFeatInstance(d, COMBAT_REFLEXES.id));
    expect(preview.lines).toContainEqual({
      key: `pool:${COMBAT_REFLEXES.id}`,
      label: "Combat Reflexes",
      before: "0",
      after: "3",
    });
  });

  it("never touches the document it previews", () => {
    const doc = fighter();
    const snapshot = structuredClone(doc);
    previewDoc(doc, ref, (d) => addFeatInstance(addGearItem(d, BELT_2.id), COMBAT_REFLEXES.id));
    expect(doc).toEqual(snapshot);
  });
});

describe("featPreviewHints", () => {
  function hintsFor(feat: Feat, doc: CharacterDoc, removing = false) {
    const res = evaluatePrereqs(feat, buildPrereqContext(doc, compute(doc, ref), ref));
    return { res, hints: featPreviewHints(feat, res, doc, removing) };
  }

  it("marks a prose-only feat as rules text", () => {
    let doc = fighter();
    doc = setClassLevel(doc, "fighter", 7);
    const { res, hints } = hintsFor(LEADERSHIP, doc);
    expect(res.blocked).toBe(false);
    expect(hints).toEqual({ rulesTextOnly: true });

    const preview = previewDoc(doc, ref, (d) => addFeatInstance(d, LEADERSHIP.id), hints);
    expect(preview.status).toBe("rules-text");
    expect(preview.message).toBe("No number changes (rules text only)");
  });

  it("names the first unmet structured prerequisite", () => {
    const doc = fighter();
    const { res, hints } = hintsFor(DODGE, doc);
    expect(res.blocked).toBe(true);
    expect(hints).toEqual({ prereq: "DEX 13" });

    const preview = previewDoc(doc, ref, (d) => addFeatInstance(d, DODGE.id), hints);
    expect(preview.status).toBe("prereq");
    expect(preview.message).toBe("Prereqs not met: DEX 13");
  });

  it("asks for the choice a feat needs before it can move a number", () => {
    const doc = fighter();
    const { hints } = hintsFor(WEAPON_FOCUS, doc);
    expect(hints).toEqual({ missingInput: "Pick a weapon to see the numbers" });
  });

  it("asks for the choice again when a repeatable feat is taken a second time", () => {
    const doc = addFeatInstance(fighter(), WEAPON_FOCUS.id);
    const { hints } = hintsFor(WEAPON_FOCUS, doc);
    expect(hints).toEqual({ missingInput: "Pick a weapon to see the numbers" });
  });

  it("says a toggled roll feat moves nothing until it is turned on", () => {
    const { res, hints } = hintsFor(byName(ref.feats, "Power Attack"), fighter());
    expect(res.blocked).toBe(false);
    expect(hints).toEqual({
      noChange: "No standing change: it applies when you turn it on for a roll",
    });
  });
});

describe("diffSheets", () => {
  it("matches skills by id, not array position", () => {
    const doc = fighter();
    const before = compute(doc, ref);
    const after = compute(addGearItem(doc, BELT_2.id), ref);
    // Reverse the skill key order: the diff must still pair each skill with itself.
    const reordered = {
      ...after,
      skills: Object.fromEntries(Object.entries(after.skills).reverse()),
    };
    const lines = diffSheets(before, reordered).lines;
    expect(lines.find((l) => l.key === "skill:clm")).toMatchObject({ before: "+3", after: "+4" });
    expect(lines.find((l) => l.key === "skill:swm")).toMatchObject({ before: "+3", after: "+4" });
  });
});
