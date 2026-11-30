import { describe, expect, it } from "bun:test";

import type { PrecisionRider } from "@pf1/schema";

import {
  precisionChipLabel,
  precisionLine,
  precisionRollFormula,
  precisionSourceLines,
} from "../src/model/precisionDisplay.js";
import { expectNoDashes } from "./houseStyle.js";

const sneak: PrecisionRider = {
  kind: "sneakAttack",
  label: "Sneak attack",
  dice: 4,
  die: 6,
  diceLabel: "4d6",
  trigger: "flanking or denied Dex, within 30 ft",
  notes: [],
  sources: [
    { source: "Rogue 3", dice: 2 },
    { source: "Gunslinger 8 (Bushwhacker)", dice: 2, scope: "firearms only" },
  ],
};

describe("precisionChipLabel", () => {
  it("reads kind then dice", () => {
    expect(precisionChipLabel(sneak)).toBe("Sneak attack +4d6");
  });
});

describe("precisionSourceLines", () => {
  it("lists each source with its dice, flagging a scoped one", () => {
    expect(precisionSourceLines(sneak)).toEqual([
      "Rogue 3: 2d6",
      "Gunslinger 8 (Bushwhacker): 2d6 (firearms only)",
    ]);
  });

  it("uses the rider's die size", () => {
    const hidden: PrecisionRider = {
      ...sneak,
      die: 8,
      sources: [{ source: "Vigilante 5", dice: 3 }],
    };
    expect(precisionSourceLines(hidden)).toEqual(["Vigilante 5: 3d8"]);
  });
});

describe("precisionRollFormula", () => {
  it("is weapon dice, static bonus, then the rider's dice in one roll", () => {
    expect(precisionRollFormula("1d6", 3, sneak)).toBe("1d6 + 3 + 4d6");
  });

  it("drops a zero bonus and survives a weapon with no dice", () => {
    expect(precisionRollFormula("1d4", 0, sneak)).toBe("1d4 + 4d6");
    expect(precisionRollFormula(undefined, 2, sneak)).toBe("2 + 4d6");
  });
});

describe("precisionLine", () => {
  it("joins riders with their triggers for the print sheet, free of dashes", () => {
    const studied: PrecisionRider = {
      ...sneak,
      kind: "studiedStrike",
      label: "Studied strike",
      diceLabel: "3d6",
      trigger: "studied target, free action on a hit",
    };
    const line = precisionLine([sneak, studied]);
    expect(line).toBe(
      "Sneak attack +4d6 (flanking or denied Dex, within 30 ft); Studied strike +3d6 (studied target, free action on a hit)",
    );
    expectNoDashes("precision line", line);
  });
});
