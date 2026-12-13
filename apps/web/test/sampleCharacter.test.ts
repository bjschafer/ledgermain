import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import { compute } from "@pf1/engine";
import type { CharacterDoc, PreparedSpell } from "@pf1/schema";

import sampleCharacterJson from "../src/data/sample-character.json";
import {
  domainSpellLevelMap,
  preparedSpells,
  restPreparedSpells,
} from "../src/model/preparedSpells.js";

const ref = loadRefData();
const sample = sampleCharacterJson as unknown as CharacterDoc;

/**
 * Bucket the doc's domain-kind preparations by the spell level each one
 * actually occupies in the chosen domains' lists. Array position says nothing
 * about level, so the fixture must resolve levels from RefData: Magic Vestment
 * sits at L3 for both War and Strength.
 */
function domainPrepsByLevel(doc: CharacterDoc): Map<number, PreparedSpell[]> {
  const levels = domainSpellLevelMap(ref, doc.build.clericDomains ?? []);
  const out = new Map<number, PreparedSpell[]>();
  for (const p of preparedSpells(doc)) {
    if ((p.kind ?? "normal") !== "domain") continue;
    const level = levels.get(p.spellId);
    expect(level).toBeDefined();
    (out.get(level!) ?? out.set(level!, []).get(level!)!).push(p);
  }
  return out;
}

describe("shipped sample character", () => {
  it("has one domain preparation per spell level, each a legal domain pick", () => {
    const byLevel = domainPrepsByLevel(sample);
    expect([...byLevel.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    for (const rows of byLevel.values()) expect(rows).toHaveLength(1);

    const nameAt = (level: number) => {
      const spellId = byLevel.get(level)![0]!.spellId;
      return ref.spells[spellId]?.name;
    };
    expect(nameAt(1)).toBe("Magic Weapon");
    expect(nameAt(2)).toBe("Bull's Strength");
    expect(nameAt(3)).toBe("Magic Vestment");
  });

  it("expends the domain slot whose spell is an active buff, and only that one", () => {
    const byLevel = domainPrepsByLevel(sample);
    const expended = [...byLevel.entries()]
      .filter(([, rows]) => rows[0]!.expended)
      .map(([level]) => level);
    expect(expended).toEqual([2]);

    const buffs = sample.live.activeBuffs ?? [];
    expect(buffs.some((b) => b.name === "Bull's Strength")).toBe(true);
  });

  it("resting recovers slots without minting a second domain slot", () => {
    const rested = restPreparedSpells(sample);
    const byLevel = domainPrepsByLevel(rested);
    expect([...byLevel.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    for (const rows of byLevel.values()) {
      expect(rows).toHaveLength(1);
      expect(rows[0]!.expended).toBe(false);
    }
    expect(() => compute(rested, ref)).not.toThrow();
  });
});
