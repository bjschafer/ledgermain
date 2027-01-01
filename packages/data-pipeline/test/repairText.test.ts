import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import { repairText } from "../src/util/repairText.js";

describe("repairText", () => {
  it.each([
    ["one critical conf irmation roll", "one critical confirmation roll"],
    ["a Ref lex saving throw", "a Reflex saving throw"],
    ["this feat's benef its apply", "this feat's benefits apply"],
    ["an artistic f lourish", "an artistic flourish"],
    ["the f irst boon", "the first boon"],
    ["inf\n  lict wounds", "inflict wounds"],
    ["half the dwarf 's level", "half the dwarf's level"],
    ["a dwarf ’s land speed", "a dwarf’s land speed"],
    ["Skill Focus (Bluff ), Dodge", "Skill Focus (Bluff), Dodge"],
    ["Style; Two- Weapon Fighting", "Style; Two-Weapon Fighting"],
    ["the downand- dirty style", "the down-and-dirty style"],
    ["his Wisdom modi?er", "his Wisdom modifier"],
    ["(13th and 18th). the devil", "(13th and 18th), the devil"],
    ["the \u0093devil nuns\u0094 has", "the “devil nuns” has"],
  ])("joins %j", (broken, fixed) => {
    expect(repairText(broken)).toBe(fixed);
  });

  it.each([
    "Ref is a poor save, and Ref low",
    "the bodythief itself is",
    "a quarterstaff is a double weapon",
    "half its level, if it is half in cover",
    "500 degrees F in summer",
    "the def in question",
    "the wolf lies down",
    "1st- and 2nd-level spells",
    "half (rounded down)",
    "Is it a modifier? Yes.",
    "At 4th level, the slayer gains",
  ])("leaves %j alone", (text) => {
    expect(repairText(text)).toBe(text);
  });
});

const DATA_DIR = join(import.meta.dir, "../data");

it("ships no repairable damage in any vendored file", () => {
  const broken: string[] = [];
  const files = readdirSync(DATA_DIR).filter((f) => f.endsWith(".json"));
  expect(files).toContain("rules.json");
  for (const file of files) {
    JSON.parse(readFileSync(join(DATA_DIR, file), "utf8"), (_key, value: unknown) => {
      if (typeof value === "string" && repairText(value) !== value) {
        broken.push(`${file}: ${value.slice(0, 120)}`);
      }
      return value;
    });
  }
  expect(broken).toEqual([]);
});
