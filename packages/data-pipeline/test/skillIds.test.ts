import { describe, expect, it } from "bun:test";

import { normalizeSkillId } from "@pf1/schema";

import { loadRefData } from "../src/index.js";
import {
  normalizeClassSkills,
  normalizeSkillFormula,
  normalizeSkillTarget,
} from "../src/transform/common.js";

describe("normalizeSkillId", () => {
  it("maps Foundry's full-name keys to the short ids", () => {
    expect(normalizeSkillId("acrobatics")).toBe("acr");
    expect(normalizeSkillId("knowledge.nature")).toBe("kna");
    expect(normalizeSkillId("senseMotive")).toBe("sen");
  });

  it("keeps a subskill suffix", () => {
    expect(normalizeSkillId("craft.alchemy")).toBe("crf.alchemy");
  });

  it("leaves short ids alone", () => {
    expect(normalizeSkillId("kna")).toBe("kna");
    expect(normalizeSkillId("crf.alchemy")).toBe("crf.alchemy");
  });

  it("fans a bare knowledge class skill out to all ten Knowledge ids", () => {
    expect(normalizeClassSkills(["perception", "knowledge", "knowledge.arcana"])).toEqual([
      "kar",
      "kdu",
      "ken",
      "kge",
      "khi",
      "klo",
      "kna",
      "kno",
      "kpl",
      "kre",
      "per",
    ]);
  });

  it("only rewrites skill targets, and keeps the Knowledge group target", () => {
    expect(normalizeSkillTarget("skill.perception")).toBe("skill.per");
    expect(normalizeSkillTarget("skill.knowledge")).toBe("skill.knowledge");
    expect(normalizeSkillTarget("skills")).toBe("skills");
    expect(normalizeSkillTarget("attack")).toBe("attack");
  });

  it("rewrites long skill ids in formula paths, subskills included", () => {
    expect(normalizeSkillFormula("if(gte(@skills.acrobatics.rank, 3), 1) + 2")).toBe(
      "if(gte(@skills.acr.rank, 3), 1) + 2",
    );
    expect(
      normalizeSkillFormula("@skills.knowledge.arcana.rank + @skills.craft.alchemy.rank"),
    ).toBe("@skills.kar.rank + @skills.crf.alchemy.rank");
    expect(
      normalizeSkillFormula(
        "@skills.knowledge.subSkills.arcana.rank + @skills.craft.subSkills.alchemy.rank",
      ),
    ).toBe("@skills.kar.rank + @skills.crf.alchemy.rank");
  });

  it("leaves short ids that prefix a long one alone", () => {
    expect(normalizeSkillFormula("@skills.int.rank + @skills.per.rank")).toBe(
      "@skills.int.rank + @skills.per.rank",
    );
  });
});

// A skill key upstream renames that the map above doesn't know passes through
// untouched, and the engine then silently never matches it. This sweep turns
// that into a red test.
describe("vendored skill ids", () => {
  const ref = loadRefData();
  const isShort = (id: string) => /^[a-z]{3}(\.|$)/.test(id);

  it("every class and race class-skill id is a short id", () => {
    const lists = [...Object.values(ref.classes), ...Object.values(ref.races)].flatMap(
      (e) => e.classSkills ?? [],
    );
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.filter((id) => !isShort(id))).toEqual([]);
  });

  it("every skill change target is a short id or the Knowledge group", () => {
    const bad = new Set<string>();
    for (const collection of [ref.buffs, ref.classFeatures, ref.items, ref.races, ref.feats]) {
      for (const entry of Object.values(collection)) {
        for (const c of entry.changes ?? []) {
          if (!c.target.startsWith("skill.")) continue;
          const id = c.target.slice(6);
          if (id !== "knowledge" && !isShort(id)) bad.add(c.target);
        }
      }
    }
    expect([...bad]).toEqual([]);
  });

  it("every @skills path in a change or uses formula uses a short id", () => {
    const bad = new Set<string>();
    const check = (formula: string) => {
      for (const [path, id] of formula.matchAll(/@skills\.([A-Za-z]+)/g)) {
        if (!isShort(id!)) bad.add(path);
      }
    };
    for (const collection of [ref.buffs, ref.classFeatures, ref.items, ref.races, ref.feats]) {
      for (const entry of Object.values(collection)) {
        for (const c of entry.changes ?? []) check(c.formula);
        if ("uses" in entry) check(entry.uses?.maxFormula ?? "");
      }
    }
    expect([...bad]).toEqual([]);
  });
});
