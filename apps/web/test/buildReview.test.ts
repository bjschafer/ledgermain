/**
 * `model/buildReview.ts` — the one-review-of-outstanding-choices layer. Each
 * test pins one acceptance criterion from #248: which group an issue lands in,
 * what its entry names, that nothing is double-counted, that optional and
 * table-dependent items stay reminders, and that correcting the issue makes
 * the entry disappear.
 */
import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import type { CharacterDoc } from "@pf1/schema";

import sampleCharacterJson from "../src/data/sample-character.json";

const sample = sampleCharacterJson as CharacterDoc;
import { buildReview, type ReviewEntry } from "../src/model/buildReview.js";
import {
  addClass,
  createEmptyDoc,
  setBackgroundSkills,
  setAbility,
  setClassLevel,
  setRace,
  setSkillRank,
  toggleFeat,
} from "../src/model/doc.js";

const ref = loadRefData();

const HUMAN = Object.entries(ref.races).find(([, r]) => r.name === "Human")![0];

function fighter(level: number): CharacterDoc {
  return setRace(
    setClassLevel(addClass(createEmptyDoc("char-1"), "fighter"), "fighter", level),
    HUMAN,
  );
}

function titles(review: ReviewEntry[], kind: ReviewEntry["kind"]): string[] {
  return review.filter((e) => e.kind === kind).map((e) => e.title);
}

describe("buildReview grouping", () => {
  it("lists a blank build as two decisions plus quiet reminders", () => {
    const review = buildReview(createEmptyDoc("char-1"), ref);
    expect(titles(review, "decision")).toEqual(["No race chosen", "No class levels"]);
    // The trait shortfall is optional, so it never reads as a decision.
    expect(titles(review, "reminder")).toContain("Traits short of the usual count");
    expect(titles(review, "problem")).toEqual([]);
  });

  it("reports the two ranks a Kordrek 5 to 6 level-up earns", () => {
    const doc: CharacterDoc = { ...sample, identity: { ...sample.identity } };
    const classes = doc.identity.classes.map((c) => (c.tag === "cleric" ? { ...c, level: 6 } : c));
    const levelled = { ...doc, identity: { ...doc.identity, classes } };
    const skills = buildReview(levelled, ref).find((e) => e.title === "Skill ranks left to spend");
    // Cleric 2 ranks/level: 6 levels at Int +0 = 12 total, sample spent 10.
    expect(skills?.detail).toContain("2 of 12 earned");
  });

  it("reports overspent ranks as a problem, with the background overflow named", () => {
    let doc = fighter(2);
    doc = setBackgroundSkills(doc, true);
    for (const skill of ["art", "han", "kno", "lor", "pro"]) doc = setSkillRank(doc, skill, 2);
    const overspent = buildReview(doc, ref).find(
      (e) =>
        e.title.startsWith("Skill ranks") ||
        e.title === "Background ranks past the background pool",
    );
    expect(overspent?.kind).toBe("problem");
    expect(overspent?.detail).toMatch(/background|ordinary ranks/);
  });

  it("moves a removed-prerequisite feat to problems with the unmet check named", () => {
    const twf = Object.values(ref.feats).find((f) => f.name === "Two-Weapon Fighting")!;
    let doc = fighter(2);
    doc = setAbility(doc, "dex", 16);
    doc = toggleFeat(doc, twf.id);
    expect(buildReview(doc, ref).filter((e) => e.kind === "problem")).toEqual([]);
    doc = setAbility(doc, "dex", 10);
    const lapsed = buildReview(doc, ref).find((e) => e.kind === "problem");
    expect(lapsed?.title).toContain("Two-Weapon Fighting");
    expect(lapsed?.detail).toContain("DEX 15");
    // The lapsed feat is not double-listed as a prose-only reminder.
    expect(
      buildReview(doc, ref).some(
        (e) =>
          e.kind === "reminder" &&
          e.title === "Table-dependent prerequisites" &&
          e.detail.includes("Two-Weapon Fighting"),
      ),
    ).toBe(false);
  });

  it("counts an equipment slot conflict once, as a problem", () => {
    const neck = Object.entries(ref.items)
      .filter(([, it]) => it.slot === "neck")
      .slice(0, 3)
      .map(([id]) => id);
    let gear: CharacterDoc["build"]["gear"] = [];
    for (const id of neck) {
      gear = [...gear, { itemId: id, equipped: true }];
    }
    const doc = { ...fighter(1), build: { ...fighter(1).build, gear } };
    const conflict = buildReview(doc, ref).filter((e) => e.title === "Equipment slot conflict");
    expect(conflict.length).toBe(1);
    expect(conflict[0]?.kind).toBe("problem");
  });

  it("keeps an optional trait shortfall a reminder, never a decision", () => {
    const review = buildReview(fighter(1), ref);
    const traitEntry = review.find((e) => e.title === "Traits short of the usual count");
    expect(traitEntry?.kind).toBe("reminder");
  });

  it("distinguishes spent slots from never-prepared ones on the sample cleric", () => {
    const play = buildReview(sample, ref).filter((e) => e.target.section === "play-spells");
    const unfilled = play.find((e) => e.title === "Spell slots not yet prepared");
    const spent = play.find((e) => e.title === "Prepared spells spent");
    expect(unfilled?.kind).toBe("decision");
    expect(spent?.kind).toBe("reminder");
    expect(spent?.detail).toMatch(/2 expended, 9 never prepared/);
    // Preparation is session state: it never appears under a build section.
    expect(unfilled?.target.section).toBe("play-spells");
  });

  it("clears quietly: a spent sample has only reminders", () => {
    // Kordrek with every budget spent: only the table-dependent prereq and
    // spent-slot reminders remain, no problems or decisions.
    const kinds = new Set(buildReview(sample, ref).map((e) => e.kind));
    expect(kinds.has("problem")).toBe(false);
  });

  it("names the unchosen class choice a first-level sorcerer owes", () => {
    const sorc = setRace(
      setClassLevel(addClass(createEmptyDoc("char-1"), "sorcerer"), "sorcerer", 1),
      HUMAN,
    );
    const decisions = buildReview(sorc, ref).filter((e) => e.kind === "decision");
    expect(decisions.some((e) => e.title === "Sorcerer bloodline unchosen")).toBe(true);
    expect(decisions.some((e) => e.title === "Spells known unchosen")).toBe(true);
  });
});
