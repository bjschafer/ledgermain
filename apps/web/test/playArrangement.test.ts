import { describe, expect, test } from "bun:test";

import {
  DEFAULT_ARRANGEMENT,
  isDefaultArrangement,
  placePanel,
  readArrangement,
  stepPanel,
  type PlayArrangement,
} from "../src/model/playArrangement";

const all = (a: PlayArrangement) => Object.values(a).flat();
const everyPanel = all(DEFAULT_ARRANGEMENT);

describe("readArrangement", () => {
  test("nothing stored, or nonsense, is the default order", () => {
    for (const stored of [null, 7, "x", [], { combat: "play-hp" }]) {
      expect(isDefaultArrangement(readArrangement(stored))).toBe(true);
    }
  });

  test("every panel has exactly one place, whatever was stored", () => {
    const read = readArrangement({
      combat: ["play-feats", "play-feats", "play-retired", 3],
      beside: ["play-feats", "play-hp"],
    });
    expect(all(read).sort()).toEqual([...everyPanel].sort());
    expect(read.combat[0]).not.toBe("play-retired");
    expect(read.beside).toContain("play-hp");
    expect(read.reference).not.toContain("play-feats");
  });

  test("a panel added since the save lands after its default neighbor", () => {
    const moved = placePanel(readArrangement(null), "play-spells", "reference", null);
    const before = { ...moved, combat: moved.combat.filter((id) => id !== "play-conditions") };
    expect(readArrangement(before)).toEqual(moved);
  });
});

describe("stepPanel", () => {
  const start = readArrangement(null);

  test("steps over panels this character doesn't show", () => {
    const shown = new Set(["play-hp", "play-buffs"]);
    const next = stepPanel(start, "play-buffs", "up", shown);
    expect(next.combat.slice(0, 4)).toEqual([
      "play-pinned",
      "play-buffs",
      "play-hp",
      "play-equipment",
    ]);
    expect(stepPanel(next, "play-buffs", "down", shown).combat.indexOf("play-buffs")).toBe(2);
  });

  test("carries on into the next zone at either end", () => {
    const shown = new Set<string>(everyPanel);
    expect(stepPanel(start, "play-stances", "down", shown).beside[0]).toBe("play-stances");
    expect(stepPanel(start, "play-spells", "up", shown).combat.at(-1)).toBe("play-spells");
  });

  test("the very first and very last panels stay put", () => {
    const shown = new Set<string>(everyPanel);
    expect(stepPanel(start, "play-pinned", "up", shown)).toBe(start);
    expect(stepPanel(start, "play-log", "down", shown)).toBe(start);
  });
});

test("placing a panel into an emptied zone works", () => {
  let a = readArrangement(null);
  for (const id of DEFAULT_ARRANGEMENT.companions) a = placePanel(a, id, "encounter", null);
  expect(a.companions).toEqual([]);
  expect(placePanel(a, "play-hp", "companions", null).companions).toEqual(["play-hp"]);
});
