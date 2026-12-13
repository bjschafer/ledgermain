/**
 * The Build tab's attention badges, extracted out of `BuildNav` so the level-up
 * toast and the mode tab can read the same answer. The counts themselves come
 * from the model functions each section's own header already uses; what is
 * checked here is the badge layer over them — which section gets flagged, in
 * what tone, and where "spend it" sends a player who just levelled.
 */
import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import type { CharacterDoc } from "@pf1/schema";

import {
  attentionBadges,
  attentionTotal,
  BUILD_SECTIONS,
  firstAttentionSection,
  visibleBuildSections,
  type AttentionBadges,
} from "../src/model/buildSections.js";
import { addClass, createEmptyDoc, setClassLevel } from "../src/model/doc.js";

const ref = loadRefData();

/** A fighter at `level`, with nothing spent: open feat slots and skill ranks. */
function fighter(level: number): CharacterDoc {
  return setClassLevel(addClass(createEmptyDoc("char-1"), "fighter"), "fighter", level);
}

describe("attentionBadges", () => {
  it("flags only the missing race and class on a blank build", () => {
    const badges = attentionBadges(createEmptyDoc("char-1"), ref);
    expect(badges["section-race"]?.tone).toBe("gold");
    expect(badges["section-classes"]?.tone).toBe("gold");
    // The traits reminder is deliberately quiet: optional items never count.
    expect(attentionTotal(badges)).toBe(2);
  });

  it("flags open feat slots and unspent skill ranks once there are levels", () => {
    const badges = attentionBadges(fighter(4), ref);
    expect(badges["section-feats"]?.count).toBeGreaterThan(0);
    expect(badges["section-feats"]?.tone).toBe("gold");
    expect(badges["section-skills"]?.count).toBeGreaterThan(0);
  });

  it("flags the ability score increase a 4th level brings", () => {
    expect(attentionBadges(fighter(3), ref)["section-abilities"]).toBeUndefined();
    const badge = attentionBadges(fighter(4), ref)["section-abilities"];
    expect(badge?.count).toBe(1);
    expect(badge?.tone).toBe("gold");
    expect(badge?.title).toBe("Ability score increases unassigned");
  });

  it("keys every badge to a real section id", () => {
    const ids = new Set(BUILD_SECTIONS.map((s) => s.id));
    for (const key of Object.keys(attentionBadges(fighter(8), ref))) {
      expect(ids.has(key)).toBe(true);
    }
  });
});

describe("attentionTotal", () => {
  it("sums the badges worth spending and ignores the informational ones", () => {
    const badges: AttentionBadges = {
      "section-feats": { count: 2, tone: "gold", title: "" },
      "section-skills": { count: 3, tone: "warn", title: "" },
      "section-traits": { count: 9, tone: "dim", title: "" },
    };
    expect(attentionTotal(badges)).toBe(5);
  });
});

describe("firstAttentionSection", () => {
  it("picks the topmost flagged section in layout order, not the first key added", () => {
    const badges: AttentionBadges = {
      "section-feats": { count: 1, tone: "gold", title: "" },
      "section-abilities": { count: 1, tone: "gold", title: "" },
    };
    expect(firstAttentionSection(badges)).toBe("section-abilities");
  });

  it("never sends a player to a merely informational badge", () => {
    const badges: AttentionBadges = {
      "section-traits": { count: 1, tone: "dim", title: "" },
    };
    expect(firstAttentionSection(badges)).toBeUndefined();
  });

  it("has nowhere to send a player with nothing outstanding", () => {
    expect(firstAttentionSection({})).toBeUndefined();
  });

  it("lands on a real section for a freshly levelled character", () => {
    const target = firstAttentionSection(attentionBadges(fighter(4), ref));
    expect(BUILD_SECTIONS.some((s) => s.id === target)).toBe(true);
  });
});

describe("visibleBuildSections", () => {
  it("drops the Spells jump target for a character who casts nothing", () => {
    const ids = visibleBuildSections(fighter(4), ref).map((s) => s.id);
    expect(ids).not.toContain("section-spells");
    expect(ids).toContain("section-feats");
  });

  it("numbers the non-caster sections i through xi with no fractional steps", () => {
    const shown = visibleBuildSections(fighter(4), ref).map((s) => [s.id, s.label, s.step]);
    expect(shown).toEqual([
      ["section-identity", "Identity", "i"],
      ["section-abilities", "Abilities", "ii"],
      ["section-race", "Race", "iii"],
      ["section-traits", "Traits", "iv"],
      ["section-classes", "Classes", "v"],
      ["section-hp", "Hit Points", "vi"],
      ["section-skills", "Skills", "vii"],
      ["section-feats", "Feats", "viii"],
      ["section-custom-abilities", "Custom", "ix"],
      ["section-gear", "Gear", "x"],
      ["section-weapons", "Weapons", "xi"],
    ]);
  });

  it("gives a caster's Spells panel the next numeral, xii", () => {
    const wizard = setClassLevel(addClass(createEmptyDoc("char-1"), "wizard"), "wizard", 1);
    const spells = visibleBuildSections(wizard, ref).find((s) => s.id === "section-spells");
    expect(spells?.step).toBe("xii");
  });
});
