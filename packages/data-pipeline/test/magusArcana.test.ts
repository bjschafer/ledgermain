import { describe, expect, it } from "bun:test";

import { loadRefData } from "../src/index.js";

/**
 * End-to-end coverage for the vendored magus-arcana catalog against the real
 * pinned Pf Data 1e slice — mirrors `ragePowers.test.ts` exactly.
 * `pfdata.test.ts` covers the generic reader in isolation.
 */
const ref = loadRefData();

describe("RefData.magusArcana", () => {
  it("has 78 entries — 64 from the Pf Data 1e dictionary plus 14 archetype-exclusive arcana folded from the archetype pack", () => {
    expect(Object.keys(ref.magusArcana)).toHaveLength(78);
  });

  it("never includes the dataset's own junk keys", () => {
    expect(ref.magusArcana.not_found).toBeUndefined();
    // Greater Arcane Redoubt redirects to arcane_redoubt_greater.
    expect(ref.magusArcana.greater_arcane_redoubt).toBeUndefined();
    expect(ref.magusArcana.arcane_redoubt_greater).toBeDefined();
  });

  it("a known entry (Pool Strike) has the expected fields, with the description's own leading bold name header parsed into nameSuffix and stripped from the prose", () => {
    const arcana = ref.magusArcana.pool_strike!;
    expect(arcana.name).toBe("Pool Strike");
    expect(arcana.nameSuffix).toBe("(Su)");
    expect(arcana.description).toContain("arcane pool");
    expect(arcana.description).not.toContain("**");
    expect(arcana.description).not.toMatch(/^<p>Pool Strike/);
    expect(arcana.sources).toEqual([{ id: "ultimate-magic" }]);
  });

  it("this source has no top-level nameSuffix field of its own — every entry's suffix is parsed from its description's bold header", () => {
    // Flamboyant Arcana, Pool Ray, Ranger Trap, Reach Magic, Throwing Magus, and
    // Vision-Clouding Strike are the only entries with NO (Ex/Su/Sp) suffix at
    // all in the source prose — confirms the parser doesn't fabricate one.
    expect(ref.magusArcana.flamboyant_arcana!.nameSuffix).toBeUndefined();
    expect(ref.magusArcana.pool_ray!.nameSuffix).toBeUndefined();
  });

  it("no emitted description anywhere retains the dataset's cross-ref or directive syntax", () => {
    for (const arcana of Object.values(ref.magusArcana)) {
      expect(arcana.description ?? "").not.toMatch(/[‹›«»]/);
      expect(arcana.description ?? "").not.toMatch(/@(?:ripple|hll|HL|hl|b|strong|i|em|span)\[/);
    }
  });

  it("every Pf Data 1e entry has a synthetic uuid and a stable slug id matching the source dictionary key", () => {
    for (const [key, arcana] of Object.entries(ref.magusArcana)) {
      if (arcana.archetypes !== undefined) continue; // folded from the archetype pack
      expect(arcana.id).toBe(key);
      expect(arcana.uuid).toBe(`pfdata:magus-arcana:${key}`);
    }
  });

  it("folds the archetype-exclusive arcana with their real archetype restriction", () => {
    const expected: Record<string, string> = {
      flurrying_arm: "magus:jistkan-artificer",
      break_spell: "magus:jistkan-artificer",
      sharpened_arm: "magus:jistkan-artificer",
      shielding_arm: "magus:jistkan-artificer",
      accursed_strike: "magus:hexcrafter",
      improved_remove_curse: "magus:hexbreaker",
      wracking_dispel: "magus:hexbreaker",
      elasticity: "magus:kapenia-dancer",
      kapenia_curse: "magus:kapenia-dancer",
      spirit_fingers: "magus:kapenia-dancer",
      spirit_step: "magus:kapenia-dancer",
      pool_sourced_athame: "magus:spellblade",
      spellblade_parry: "magus:spellblade",
      throw_athame: "magus:spellblade",
    };
    for (const [id, archetypeId] of Object.entries(expected)) {
      const arcana = ref.magusArcana[id];
      expect(arcana, `missing folded arcana ${id}`).toBeDefined();
      expect(arcana!.archetypes).toEqual([archetypeId]);
      expect(arcana!.uuid).toBe(`archetype:magus-arcana:${id}`);
      expect(arcana!.description).toBeTruthy();
      expect(ref.archetypes[archetypeId], `unknown archetype ${archetypeId}`).toBeDefined();
    }
    expect(ref.magusArcana.flurrying_arm!.description).toContain("flurry of blows");
    expect(ref.magusArcana.flurrying_arm!.nameSuffix).toBe("(Ex)");
  });

  it("does not duplicate Dark Shifter — the general Pf Data 1e entry stays unrestricted", () => {
    expect(ref.magusArcana.dark_shifter).toBeDefined();
    expect(ref.magusArcana.dark_shifter!.archetypes).toBeUndefined();
  });

  it("never emits a phantom magus:magus-*-arcana archetype", () => {
    for (const archetype of Object.values(ref.archetypes)) {
      expect(archetype.id).not.toMatch(/^magus:magus-.*-arcana$/);
    }
  });

  it("meta records a hash for magus-arcana.json and the collection count", () => {
    expect(ref.meta.hashes["magus-arcana.json"]).toMatch(/^[0-9a-f]{64}$/);
    expect(ref.meta.counts.magusArcana).toBe(78);
  });
});
