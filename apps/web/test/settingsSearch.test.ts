import { describe, expect, test } from "bun:test";

import { searchSettings, type SearchTarget } from "../src/model/settingsSearch";

function target(sectionId: string, label: string, group: string): SearchTarget<null> {
  return {
    sectionId,
    group,
    sectionLabel: label,
    sectionTitle: label,
    label,
    kind: "section",
    ref: null,
  };
}

const targets: SearchTarget<null>[] = [
  {
    ...target("settings-rest", "Rest Healing", "Rules"),
    kind: "control",
    label: "Natural (1×level per night, RAW)",
  },
  target("settings-rest", "Rest Healing", "Rules"),
  target("settings-xp", "Experience", "Rules"),
  target("settings-hp-mode", "HP Mode", "Rules"),
  target("settings-cleric-wis", "Cleric Wisdom", "Variants & House Rules"),
  target("settings-export-import", "Export / Import", "Data"),
  target("settings-danger", "Delete & Reset", "Danger Zone"),
  {
    ...target("settings-danger", "Delete & Reset", "Danger Zone"),
    kind: "control",
    label: "Delete this character",
  },
  target("settings-erase-account", "Erase Server Data", "Danger Zone"),
  target("settings-whats-new", "What's New", "About"),
];

const ids = (query: string) => searchSettings(targets, query).map((t) => t.sectionId);

describe("settings search", () => {
  test("aliases: XP, HP, rest, export, delete, house rules", () => {
    expect(ids("xp")).toEqual(["settings-xp"]);
    expect(ids("xp track")).toEqual(["settings-xp"]);
    expect(ids("hp")[0]).toBe("settings-hp-mode");
    expect(ids("rest")).toContain("settings-rest");
    expect(ids("backup")).toEqual(["settings-export-import"]);
    expect(ids("delete")[0]).toBe("settings-danger");
    expect(ids("house rules")).toEqual(["settings-cleric-wis"]);
  });

  test("matching is case-insensitive and word-prefix", () => {
    expect(ids("XP")).toEqual(["settings-xp"]);
    expect(ids("Cleric")).toEqual(["settings-cleric-wis"]);
    expect(ids("nat")).toContain("settings-rest");
    // "hp" must not match inside "chip".
    expect(ids("hp")).not.toContain("settings-rest");
  });

  test("an option label matches with its panel for context", () => {
    const hits = searchSettings(targets, "natural");
    expect(hits.map((h) => h.sectionId)).toContain("settings-rest");
    expect(hits.some((h) => h.kind === "control" && h.label.includes("Natural"))).toBe(true);
  });

  test("nonsense and blank queries match nothing", () => {
    expect(ids("zzzqx")).toEqual([]);
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
  });

  test("every word of a multiword query must land somewhere", () => {
    expect(ids("cleric wisdom")).toEqual(["settings-cleric-wis"]);
    expect(ids("cleric export")).toEqual([]);
  });
});
