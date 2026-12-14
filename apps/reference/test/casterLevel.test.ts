import { describe, expect, it } from "bun:test";

import {
  commitCasterLevelEdit,
  defaultCasterLevel,
  displayedCasterLevel,
  parseCasterLevelDraft,
  parseCasterLevelParam,
  startCasterLevelEdit,
  type CasterLevelEdit,
} from "../src/model/casterLevel.js";

function edit(draft: string, cl = 5): CasterLevelEdit {
  return { draft, cl };
}

describe("defaultCasterLevel", () => {
  it("is the level a full caster first gets the spell", () => {
    expect(defaultCasterLevel({ level: 1 })).toBe(1);
    expect(defaultCasterLevel({ level: 3 })).toBe(5);
    expect(defaultCasterLevel({ level: 9 })).toBe(17);
  });

  it("starts each spell's edit buffer at its own default", () => {
    expect(startCasterLevelEdit({ level: 3 })).toEqual({ draft: "5", cl: 5 });
    expect(displayedCasterLevel(startCasterLevelEdit({ level: 1 }))).toBe(1);
  });
});

describe("caster level editing", () => {
  it("keeps the committed level while the field is empty or half-typed", () => {
    // Backspace over 5 leaves ""; stats must stay at 5, not jump to 1.
    expect(displayedCasterLevel(edit(""))).toBe(5);
    // Typing 8 after that is the first usable level, not 18.
    expect(displayedCasterLevel(edit("8"))).toBe(8);
    expect(displayedCasterLevel(edit("4"))).toBe(4);
    expect(displayedCasterLevel(edit("41"))).toBe(5);
    expect(displayedCasterLevel(edit("8.5"))).toBe(5);
    expect(displayedCasterLevel(edit("abc"))).toBe(5);
  });

  it("treats only whole numbers from 1 through 40 as usable while typing", () => {
    expect(parseCasterLevelDraft("1")).toBe(1);
    expect(parseCasterLevelDraft("40")).toBe(40);
    expect(parseCasterLevelDraft(" 8 ")).toBe(8);
    expect(parseCasterLevelDraft("08")).toBe(8);
    expect(parseCasterLevelDraft("0")).toBeNull();
    expect(parseCasterLevelDraft("41")).toBeNull();
    expect(parseCasterLevelDraft("-3")).toBeNull();
    expect(parseCasterLevelDraft("8.5")).toBeNull();
    expect(parseCasterLevelDraft("")).toBeNull();
  });

  it("commits on blur/Enter by clamping into 1 through 40", () => {
    expect(commitCasterLevelEdit(edit("8"))).toEqual({ draft: "8", cl: 8 });
    expect(commitCasterLevelEdit(edit("0"))).toEqual({ draft: "1", cl: 1 });
    expect(commitCasterLevelEdit(edit("1"))).toEqual({ draft: "1", cl: 1 });
    expect(commitCasterLevelEdit(edit("40"))).toEqual({ draft: "40", cl: 40 });
    expect(commitCasterLevelEdit(edit("41"))).toEqual({ draft: "40", cl: 40 });
    expect(commitCasterLevelEdit(edit("-3"))).toEqual({ draft: "1", cl: 1 });
    expect(commitCasterLevelEdit(edit("8.5"))).toEqual({ draft: "9", cl: 9 });
  });

  it("recovers empty and non-numeric edits to the last committed level", () => {
    expect(commitCasterLevelEdit(edit(""))).toEqual({ draft: "5", cl: 5 });
    expect(commitCasterLevelEdit(edit("   "))).toEqual({ draft: "5", cl: 5 });
    expect(commitCasterLevelEdit(edit("abc"))).toEqual({ draft: "5", cl: 5 });
    expect(commitCasterLevelEdit(edit("4e"))).toEqual({ draft: "5", cl: 5 });
  });
});

describe("parseCasterLevelParam", () => {
  it("accepts a whole level from 1 through 40 and rejects the rest", () => {
    expect(parseCasterLevelParam("12")).toBe(12);
    expect(parseCasterLevelParam("1")).toBe(1);
    expect(parseCasterLevelParam("40")).toBe(40);
    expect(parseCasterLevelParam("0")).toBeUndefined();
    expect(parseCasterLevelParam("41")).toBeUndefined();
    expect(parseCasterLevelParam("x")).toBeUndefined();
    expect(parseCasterLevelParam(null)).toBeUndefined();
  });
});
