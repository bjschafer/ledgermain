/**
 * The print route's pure half: paper defaults, the ordered plan with its
 * misses, and the rules-section slice. The view is exercised through the
 * browser; these pin the decisions a PDF check would otherwise have to
 * rediscover.
 */
import { describe, expect, it } from "bun:test";

import {
  defaultCardSize,
  isCardSize,
  pageRule,
  planCards,
  printRefForSaved,
  printRefKey,
  printRefLabel,
  resolveCardSize,
  sliceRuleHtml,
  type PrintRef,
} from "../src/model/printPlan.js";

const fireball: PrintRef = { kind: "entry", collection: "spells", id: "fireball" };
const charge: PrintRef = {
  kind: "entry",
  collection: "rules",
  id: "charge",
  section: "movement-during-a-charge",
};
const summon: PrintRef = {
  kind: "summon",
  spell: "sm",
  level: 3,
  creature: "dog",
  feats: ["augment-summoning"],
  evo: [],
};

describe("card sizes", () => {
  it("defaults rules and class options to Letter, everything else to half letter", () => {
    expect(defaultCardSize(fireball)).toBe("half-letter");
    expect(defaultCardSize(charge)).toBe("letter");
    expect(defaultCardSize({ kind: "entry", collection: "class-options", id: "fire-domain" })).toBe(
      "letter",
    );
    expect(defaultCardSize(summon)).toBe("half-letter");
  });

  it("lets an explicit pick win over the type default", () => {
    expect(resolveCardSize(fireball, "index-card")).toBe("index-card");
    expect(resolveCardSize(charge, "a6")).toBe("a6");
    expect(resolveCardSize(charge, undefined)).toBe("letter");
  });

  it("rejects unknown sizes and writes the paper size into the page rule", () => {
    expect(isCardSize("a6")).toBe(true);
    expect(isCardSize("a5")).toBe(false);
    expect(isCardSize(null)).toBe(false);
    expect(pageRule("a4")).toBe("@page { size: 210mm 297mm; margin: 15mm; }");
  });
});

describe("print plan", () => {
  it("keeps the asked-for order and reports misses in order", () => {
    const entries = new Map<string, { name: string }>([
      ["entry:spells/fireball", { name: "Fireball" }],
      ["summon:sm/3/dog", { name: "Dog" }],
    ]);
    const plan = planCards([fireball, charge, summon], (ref) => entries.get(printRefKey(ref)));
    expect(plan.cards.map((card) => card.entry.name)).toEqual(["Fireball", "Dog"]);
    expect(plan.cards.map((card) => printRefKey(card.ref))).toEqual([
      "entry:spells/fireball",
      "summon:sm/3/dog",
    ]);
    expect(plan.misses).toEqual([charge]);
  });

  it("preserves the saved rule section and each variant of a summon in collection order", () => {
    const variants = [
      printRefForSaved({ ...charge, label: "Movement during a Charge" }),
      printRefForSaved({
        kind: "summon",
        spell: "sm",
        level: 3,
        label: "Dog",
        params: { feats: ["augment-summoning"], evo: [], cl: 7, creature: "dog" },
      }),
      printRefForSaved({
        kind: "summon",
        spell: "sm",
        level: 3,
        label: "Dog",
        params: { feats: [], evo: [], cl: 10, creature: "dog" },
      }),
    ];
    const refs = variants.filter((ref) => ref !== null);
    const plan = planCards(refs, (ref) =>
      ref.kind === "summon" ? { name: "Dog" } : { name: "Charge" },
    );
    expect(plan.cards.map(({ ref }) => (ref.kind === "summon" ? ref.cl : ref.section))).toEqual([
      "movement-during-a-charge",
      7,
      10,
    ]);
  });

  it("names a missing entry for the notice", () => {
    expect(printRefLabel(fireball)).toBe('a spell with id "fireball"');
    expect(printRefLabel(summon)).toBe('the creature "dog"');
  });
});

const RULES_HTML = [
  '<h2 data-section="one">One</h2>',
  "<p>First section.</p>",
  '<p data-section="run-in"><strong>Run-in:</strong> second section.</p>',
  '<h3 data-section="three">Three</h3>',
  "<p>Third section.</p>",
  '<h2 data-section="four">Four</h2>',
  "<p>Fourth section.</p>",
].join("");

describe("rules section slice", () => {
  it("keeps everything nested under a heading, up to the next heading of its rank", () => {
    expect(sliceRuleHtml(RULES_HTML, "one")).toEqual({
      html: [
        '<h2 data-section="one">One</h2>',
        "<p>First section.</p>",
        '<p data-section="run-in"><strong>Run-in:</strong> second section.</p>',
        '<h3 data-section="three">Three</h3>',
        "<p>Third section.</p>",
      ].join(""),
      sliced: true,
    });
  });

  it("ends a run-in head at the next heading, which outranks it", () => {
    expect(sliceRuleHtml(RULES_HTML, "run-in")).toEqual({
      html: '<p data-section="run-in"><strong>Run-in:</strong> second section.</p>',
      sliced: true,
    });
  });

  it("ends a subheading at the next higher heading", () => {
    expect(sliceRuleHtml(RULES_HTML, "three")).toEqual({
      html: '<h3 data-section="three">Three</h3><p>Third section.</p>',
      sliced: true,
    });
  });

  it("prints the last section to the end of the page", () => {
    expect(sliceRuleHtml(RULES_HTML, "four")).toEqual({
      html: '<h2 data-section="four">Four</h2><p>Fourth section.</p>',
      sliced: true,
    });
  });

  it("prints the whole page when no section was asked for or the id is stale", () => {
    expect(sliceRuleHtml(RULES_HTML)).toEqual({ html: RULES_HTML, sliced: false });
    expect(sliceRuleHtml(RULES_HTML, "gone")).toEqual({ html: RULES_HTML, sliced: false });
  });
});
