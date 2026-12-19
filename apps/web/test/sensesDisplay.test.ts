import { describe, expect, it } from "bun:test";

import type { DerivedSense } from "@pf1/schema";

import { senseChipLabel, senseSources } from "../src/model/sensesDisplay.js";

function sense(over: Partial<DerivedSense> = {}): DerivedSense {
  return {
    kind: "darkvision",
    label: "Darkvision",
    range: 60,
    components: [
      { source: "Dwarf", sourceId: "race-dwarf", type: "racial", value: 60, applied: true },
    ],
    ...over,
  };
}

describe("senseChipLabel", () => {
  it("appends the range for a ranged sense", () => {
    expect(senseChipLabel(sense())).toBe("Darkvision 60 ft.");
  });

  it("leaves a rangeless flag sense bare", () => {
    expect(
      senseChipLabel(sense({ kind: "lowLight", label: "Low-light vision", range: undefined })),
    ).toBe("Low-light vision");
  });
});

describe("senseSources", () => {
  it("names the granting source with its range", () => {
    expect(senseSources(sense())).toEqual([{ source: "Dwarf", detail: "60 ft.", applied: true }]);
  });

  it("puts the winner first and strikes the shorter-ranged grants it supersedes", () => {
    const overridden = sense({
      range: 90,
      components: [
        { source: "Half-Orc", type: "racial", value: 60, applied: false },
        { source: "Acute Darkvision", type: "base", value: 90, applied: true },
      ],
    });
    expect(senseSources(overridden)).toEqual([
      { source: "Acute Darkvision", detail: "90 ft.", applied: true },
      { source: "Half-Orc", detail: "60 ft.", applied: false },
    ]);
  });

  it("omits the range on a flag sense, where a value would be meaningless", () => {
    const flag = sense({
      kind: "lowLight",
      label: "Low-light vision",
      range: undefined,
      components: [
        { source: "Elf", type: "racial", value: 1, applied: true },
        { source: "Shadow's Sight", type: "untyped", value: 1, applied: false },
      ],
    });
    expect(senseSources(flag)).toEqual([
      { source: "Elf", applied: true },
      { source: "Shadow's Sight", applied: false },
    ]);
  });
});
