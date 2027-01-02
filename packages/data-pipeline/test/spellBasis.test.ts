import { describe, expect, it } from "bun:test";
import type { Spell } from "@pf1/schema";

import { loadRefData } from "../src/index.js";
import { applySpellBasis } from "../src/transform/spellBasis.js";

const ref = loadRefData();

/** Names of the spells `name`'s text is written against, in the vendored data. */
function basisOf(name: string): string[] {
  const spell = Object.values(ref.spells).find((s) => s.name === name);
  if (!spell) throw new Error(`spell not found: ${name}`);
  return (spell.basedOn ?? []).map((id) => ref.spells[id]!.name);
}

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
