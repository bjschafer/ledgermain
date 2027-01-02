import { describe, expect, it } from "bun:test";
import type { Spell } from "@pf1/schema";

import { loadRefData } from "../src/index.js";
import { applySpellBasis } from "../src/transform/spellBasis.js";

const ref = loadRefData();

/** Names of the spells `name` points at through `field`, in the vendored data. */
function namesIn(field: "basedOn" | "seeAlso", name: string): string[] {
  const spell = Object.values(ref.spells).find((s) => s.name === name);
  if (!spell) throw new Error(`spell not found: ${name}`);
  return (spell[field] ?? []).map((id) => ref.spells[id]!.name);
}
const basisOf = (name: string) => namesIn("basedOn", name);
const seeAlsoOf = (name: string) => namesIn("seeAlso", name);

describe("Spell.basedOn", () => {
  it("resolves a qualifier the source files after the comma", () => {
    expect(basisOf("Restoration")).toEqual(["Restoration, Lesser"]);
    expect(basisOf("Restoration, Greater")).toEqual(["Restoration, Lesser"]);
    expect(basisOf("Cure Critical Wounds, Mass")).toEqual(["Cure Light Wounds, Mass"]);
    expect(basisOf("Create Demiplane")).toEqual(["Create Demiplane, Lesser"]);
  });

  it("follows a chain of references, nearest first", () => {
    expect(basisOf("Beast Shape IV")).toEqual([
      "Beast Shape III",
      "Beast Shape II",
      "Beast Shape I",
    ]);
  });

  it("keeps a name that itself starts with the word spell", () => {
    expect(basisOf("Spell Immunity, Greater")).toEqual(["Spell Immunity"]);
  });

  it("ignores a reference that covers only one use of the spell", () => {
    expect(basisOf("Heal")).toEqual([]);
    expect(basisOf("Harm")).toEqual([]);
    expect(basisOf("Polymorph")).toEqual([]);
  });

  it("ignores a reference about something the spell creates", () => {
    expect(basisOf("Mage's Magnificent Mansion")).toEqual([]);
  });

  it("leaves spells that stand on their own alone", () => {
    expect(basisOf("Restoration, Lesser")).toEqual([]);
    expect(basisOf("Fireball")).toEqual([]);
  });

  it("terminates when two spells are written against each other", () => {
    const spell = (id: string, name: string, description: string) =>
      ({ id, name, description }) as Spell;
    const pair = [
      spell("a", "Alpha Ward", "<p>This spell functions like beta ward, except louder.</p>"),
      spell("b", "Beta Ward", "<p>This spell functions like <em>alpha ward</em>.</p>"),
    ];
    applySpellBasis(pair);
    expect(pair.map((s) => s.basedOn)).toEqual([["b"], ["a"]]);
  });
});

describe("Spell.seeAlso", () => {
  it("names the spell each conditional use functions as, in reading order", () => {
    expect(seeAlsoOf("Polymorph")).toEqual(["Beast Shape II", "Elemental Body I", "Alter Self"]);
    expect(seeAlsoOf("Heal")).toEqual(["Harm"]);
    expect(seeAlsoOf("Harm")).toEqual(["Heal"]);
  });

  it("names the spell something it creates functions as", () => {
    expect(seeAlsoOf("Mage's Magnificent Mansion")).toEqual(["Unseen Servant"]);
  });

  it("reads a whole list, through the source's misprint of Beast Shape IV", () => {
    expect(seeAlsoOf("Shapechange")).toEqual([
      "Alter Self",
      "Beast Shape IV",
      "Elemental Body IV",
      "Form of the Dragon III",
      "Giant Form II",
      "Plant Shape III",
    ]);
  });

  it("leaves out a spell already quoted in full", () => {
    expect(seeAlsoOf("Restoration")).toEqual([]);
    expect(seeAlsoOf("Polymorph Familiar")).toEqual([
      "Beast Shape II",
      "Beast Shape III",
      "Beast Shape IV",
    ]);
    // "functions like Summon Genie, Lesser" is not also a reference to Summon Genie.
    expect(seeAlsoOf("Summon Genie, Greater")).toEqual([]);
  });

  it("ignores a spell's name inside another noun", () => {
    // "acts as a light catapult", "treated as the scrying sensor".
    expect(seeAlsoOf("Siege of Trees")).toEqual([]);
    expect(seeAlsoOf("Jungle Mind")).toEqual([]);
  });
});
