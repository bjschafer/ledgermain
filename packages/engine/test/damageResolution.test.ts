import { describe, expect, it } from "bun:test";

import type { DefenseEntry, Defenses } from "@pf1/schema";

import { qualifierBypassedBy, resolveDamage } from "../src/damage-resolution.js";

/** Minimal DR/resistance entry — `components` is provenance the resolver ignores. */
function entry(total: number, qualifier: string): DefenseEntry {
  return { total, qualifier, components: [] };
}

function defenses(dr: DefenseEntry[] = [], resistances: DefenseEntry[] = []): Defenses {
  return { dr, resistances };
}

describe("no defenses", () => {
  it("passes damage through untouched when the character has none", () => {
    const out = resolveDamage([{ amount: 12, type: "weapon" }], undefined);
    expect(out.raw).toBe(12);
    expect(out.final).toBe(12);
    expect(out.reductions).toEqual([]);
  });
});

describe("damage reduction applies once per attack, not per type", () => {
  it("meets DR once against the combined physical total", () => {
    // 12 slashing + 6 piercing vs DR 10/— is 18 - 10 = 8, NOT 18 - 20 = 0.
    const out = resolveDamage(
      [
        { amount: 12, type: "slashing" },
        { amount: 6, type: "piercing" },
      ],
      defenses([entry(10, "—")]),
    );
    expect(out.final).toBe(8);
    expect(out.reductions).toEqual([{ label: "DR 10/—", absorbed: 10 }]);
  });

  it("leaves energy in the same hit untouched by DR", () => {
    // "12 bludgeoning and 6 cold" vs DR 10/—: DR eats 10 of the bludgeoning.
    const out = resolveDamage(
      [
        { amount: 12, type: "bludgeoning" },
        { amount: 6, type: "cold" },
      ],
      defenses([entry(10, "—")]),
    );
    expect(out.final).toBe(8);
    expect(out.terms).toEqual([
      { amount: 12, type: "bludgeoning", final: 2 },
      { amount: 6, type: "cold", final: 6 },
    ]);
  });

  it("never reduces below zero", () => {
    const out = resolveDamage([{ amount: 3, type: "weapon" }], defenses([entry(10, "—")]));
    expect(out.final).toBe(0);
    expect(out.reductions).toEqual([{ label: "DR 10/—", absorbed: 3 }]);
  });

  it("ignores DR entirely for unspecified damage", () => {
    const out = resolveDamage([{ amount: 9, type: "unspecified" }], defenses([entry(10, "—")]));
    expect(out.final).toBe(9);
    expect(out.reductions).toEqual([]);
  });
});

describe("multiple DR lines don't stack — the best applicable one applies", () => {
  const both = defenses([entry(5, "—"), entry(10, "magic")]);

  it("uses the higher line when nothing bypasses", () => {
    expect(resolveDamage([{ amount: 20, type: "weapon" }], both).final).toBe(10);
  });

  it("falls back to DR/— once the better line is bypassed", () => {
    const out = resolveDamage([{ amount: 20, type: "weapon" }], both, { bypasses: ["magic"] });
    expect(out.final).toBe(15);
    expect(out.reductions).toEqual([{ label: "DR 5/—", absorbed: 5 }]);
  });

  it("still applies DR/— when every qualified line is bypassed", () => {
    const out = resolveDamage([{ amount: 20, type: "weapon" }], defenses([entry(5, "—")]), {
      bypasses: ["adamantine", "magic"],
    });
    expect(out.final).toBe(15);
  });
});

describe("bypasses", () => {
  it("removes a single-qualifier line", () => {
    const out = resolveDamage(
      [{ amount: 20, type: "weapon" }],
      defenses([entry(10, "adamantine")]),
      {
        bypasses: ["adamantine"],
      },
    );
    expect(out.final).toBe(20);
    expect(out.reductions).toEqual([]);
  });

  it("normalizes the supplied bypass spelling", () => {
    const out = resolveDamage(
      [{ amount: 20, type: "weapon" }],
      defenses([entry(10, "cold-iron")]),
      {
        bypasses: ["coldIron"],
      },
    );
    expect(out.final).toBe(20);
  });

  it("is bypassed by damage of the qualifying physical type", () => {
    // DR 5/bludgeoning vs a mace: the damage itself satisfies the qualifier.
    const out = resolveDamage(
      [{ amount: 12, type: "bludgeoning" }],
      defenses([entry(5, "bludgeoning")]),
    );
    expect(out.final).toBe(12);
  });

  it("is NOT bypassed by weapon damage of unstated subtype", () => {
    // An unstated B/P/S subtype is not evidence of the right one.
    const out = resolveDamage(
      [{ amount: 12, type: "weapon" }],
      defenses([entry(5, "bludgeoning")]),
    );
    expect(out.final).toBe(7);
  });
});

describe("compound qualifiers", () => {
  it("requires both halves of an 'and' qualifier", () => {
    expect(qualifierBypassedBy("silver-and-magic", ["silver"])).toBe(false);
    expect(qualifierBypassedBy("silver-and-magic", ["silver", "magic"])).toBe(true);
  });

  it("accepts either half of an 'or' qualifier", () => {
    expect(qualifierBypassedBy("cold-iron-or-good", ["good"])).toBe(true);
    expect(qualifierBypassedBy("cold-iron-or-good", ["cold-iron"])).toBe(true);
    expect(qualifierBypassedBy("cold-iron-or-good", ["magic"])).toBe(false);
  });

  it("never treats DR/— as bypassable", () => {
    expect(qualifierBypassedBy("—", ["adamantine", "magic", "epic"])).toBe(false);
  });
});

describe("energy resistance applies per type", () => {
  it("reduces only the matching energy type", () => {
    const out = resolveDamage(
      [
        { amount: 12, type: "fire" },
        { amount: 6, type: "cold" },
      ],
      defenses([], [entry(10, "fire")]),
    );
    expect(out.final).toBe(8);
    expect(out.terms).toEqual([
      { amount: 12, type: "fire", final: 2 },
      { amount: 6, type: "cold", final: 6 },
    ]);
  });

  it("does nothing when no resistance matches", () => {
    const out = resolveDamage([{ amount: 6, type: "cold" }], defenses([], [entry(10, "fire")]));
    expect(out.final).toBe(6);
    expect(out.reductions).toEqual([]);
  });

  it("never reduces below zero", () => {
    const out = resolveDamage([{ amount: 4, type: "fire" }], defenses([], [entry(10, "fire")]));
    expect(out.final).toBe(0);
    expect(out.reductions).toEqual([{ label: "Resist fire 10", absorbed: 4 }]);
  });

  it("shares one pool across terms of the same type in a single hit", () => {
    const out = resolveDamage(
      [
        { amount: 6, type: "fire" },
        { amount: 6, type: "fire" },
      ],
      defenses([], [entry(10, "fire")]),
    );
    expect(out.final).toBe(2);
  });
});

describe("DR and resistance together", () => {
  it("applies each to its own branch of the hit", () => {
    // "12 bludgeoning and 6 cold" vs DR 10/— and Resist Cold 5 -> 2 + 1.
    const out = resolveDamage(
      [
        { amount: 12, type: "bludgeoning" },
        { amount: 6, type: "cold" },
      ],
      defenses([entry(10, "—")], [entry(5, "cold")]),
    );
    expect(out.raw).toBe(18);
    expect(out.final).toBe(3);
    expect(out.reductions).toEqual([
      { label: "DR 10/—", absorbed: 10 },
      { label: "Resist cold 5", absorbed: 5 },
    ]);
  });
});

describe("ablative pools", () => {
  const stoneskinDr = defenses([
    {
      total: 10,
      qualifier: "adamantine",
      components: [
        { source: "Stoneskin", sourceId: "buff-1", type: "untyped", value: 10, applied: true },
      ],
    },
  ]);

  const stoneskinPool = (remaining: number) => [
    { id: "buff-1", label: "Stoneskin", remaining, kind: "dr" as const },
  ];

  it("bounds its DR line and drains by exactly what that line absorbed", () => {
    const out = resolveDamage([{ amount: 25, type: "weapon" }], stoneskinDr, {
      pools: stoneskinPool(150),
    });
    expect(out.final).toBe(15);
    expect(out.pools).toEqual([{ id: "buff-1", absorbed: 10, exhausted: false }]);
  });

  it("a nearly-spent pool caps the DR to what is left", () => {
    // 4 left, so DR 10/adamantine can only prevent 4 of the 25.
    const out = resolveDamage([{ amount: 25, type: "weapon" }], stoneskinDr, {
      pools: stoneskinPool(4),
    });
    expect(out.final).toBe(21);
    expect(out.pools).toEqual([{ id: "buff-1", absorbed: 4, exhausted: true }]);
  });

  it("loses to a smaller but unlimited DR line once nearly spent", () => {
    const both = defenses([entry(5, "—"), ...stoneskinDr.dr]);
    const out = resolveDamage([{ amount: 25, type: "weapon" }], both, {
      pools: stoneskinPool(2),
    });
    // DR 5/— absorbs 5, beating the 2 a spent stoneskin could manage.
    expect(out.final).toBe(20);
    expect(out.reductions).toEqual([{ label: "DR 5/—", absorbed: 5 }]);
    expect(out.pools).toEqual([]);
  });

  it("an energy pool absorbs its type outright, ahead of resistance", () => {
    // Protection from energy soaks fire entirely until spent; resist energy
    // only sees what is left. 30 fire vs a 20-point pool + Resist Fire 10 -> 0.
    const out = resolveDamage([{ amount: 30, type: "fire" }], defenses([], [entry(10, "fire")]), {
      pools: [
        {
          id: "pfe",
          label: "Protection From Energy",
          remaining: 20,
          kind: "energy",
          element: "fire",
        },
      ],
    });
    expect(out.final).toBe(0);
    expect(out.pools).toEqual([{ id: "pfe", absorbed: 20, exhausted: true }]);
  });

  it("an energy pool ignores damage of another type", () => {
    const out = resolveDamage([{ amount: 30, type: "cold" }], undefined, {
      pools: [
        {
          id: "pfe",
          label: "Protection From Energy",
          remaining: 20,
          kind: "energy",
          element: "fire",
        },
      ],
    });
    expect(out.final).toBe(30);
    expect(out.pools).toEqual([]);
  });

  it("reports exhaustion only when the pool actually hits zero", () => {
    const out = resolveDamage([{ amount: 5, type: "fire" }], undefined, {
      pools: [
        {
          id: "pfe",
          label: "Protection From Energy",
          remaining: 20,
          kind: "energy",
          element: "fire",
        },
      ],
    });
    expect(out.pools).toEqual([{ id: "pfe", absorbed: 5, exhausted: false }]);
  });
});

describe("immunity", () => {
  const immuneTo = (...types: string[]): Defenses => ({
    dr: [],
    resistances: [],
    immunities: types.map((qualifier) => ({ qualifier, components: [] })),
  });

  it("takes the immune type to zero and leaves the rest alone", () => {
    const out = resolveDamage(
      [
        { amount: 30, type: "fire" },
        { amount: 6, type: "cold" },
      ],
      immuneTo("fire"),
    );
    expect(out.final).toBe(6);
    expect(out.reductions).toEqual([{ label: "Immune to fire", absorbed: 30 }]);
  });

  it("covers every immune type in one hit", () => {
    const out = resolveDamage(
      [
        { amount: 10, type: "fire" },
        { amount: 10, type: "cold" },
      ],
      immuneTo("fire", "cold"),
    );
    expect(out.final).toBe(0);
    expect(out.reductions).toHaveLength(2);
  });

  it("does not spend an ablative pool on damage already taken to zero", () => {
    // The reason immunity resolves first: a protection from energy charge
    // must not be burned on a type the character shrugs off entirely.
    const out = resolveDamage([{ amount: 30, type: "fire" }], immuneTo("fire"), {
      pools: [
        {
          id: "pfe",
          label: "Protection From Energy",
          remaining: 60,
          kind: "energy",
          element: "fire",
        },
      ],
    });
    expect(out.final).toBe(0);
    expect(out.pools).toEqual([]);
  });

  it("does not let DR claim to absorb physical damage immunity already zeroed", () => {
    const d: Defenses = {
      dr: [entry(10, "—")],
      resistances: [],
      immunities: [{ qualifier: "slashing", components: [] }],
    };
    const out = resolveDamage(
      [
        { amount: 20, type: "slashing" },
        { amount: 12, type: "bludgeoning" },
      ],
      d,
    );
    // Slashing is gone; DR meets only the 12 bludgeoning.
    expect(out.final).toBe(2);
    expect(out.reductions).toEqual([
      { label: "Immune to slashing", absorbed: 20 },
      { label: "DR 10/—", absorbed: 10 },
    ]);
  });

  it("ignores immunity to a type not present in the hit", () => {
    const out = resolveDamage([{ amount: 8, type: "cold" }], immuneTo("fire"));
    expect(out.final).toBe(8);
    expect(out.reductions).toEqual([]);
  });

  it("never reports a reduction for a zero-amount immune term", () => {
    const out = resolveDamage([{ amount: 0, type: "fire" }], immuneTo("fire"));
    expect(out.reductions).toEqual([]);
  });
});

describe("precision and nonlethal tags", () => {
  const effectImmune = (...slugs: string[]): Defenses => ({
    dr: [],
    resistances: [],
    effectImmunities: slugs.map((qualifier) => ({ qualifier, components: [] })),
  });

  it("zeroes only the precision part of a sneak attack against precision immunity", () => {
    // Elementals and oozes are immune to precision damage (Bestiary): the
    // 8 weapon damage lands, the 7 sneak attack does not.
    const out = resolveDamage(
      [
        { amount: 8, type: "weapon" },
        { amount: 7, type: "weapon", precision: true },
      ],
      effectImmune("precisionDamage"),
    );
    expect(out.final).toBe(8);
    expect(out.reductions).toEqual([{ label: "Immune to precision damage", absorbed: 7 }]);
    expect(out.terms[1]).toEqual({ amount: 7, type: "weapon", precision: true, final: 0 });
  });

  it("leaves precision damage alone without the immunity", () => {
    const out = resolveDamage([{ amount: 7, type: "weapon", precision: true }], undefined);
    expect(out.final).toBe(7);
  });

  it("reports the nonlethal part of what gets through separately", () => {
    // DR applies to the whole physical hit, then the survivor splits by tag:
    // 10 + 6 = 16 physical, DR 5/— leaves 11, absorbed greedily from the
    // first term, so 5 lethal and 6 nonlethal.
    const out = resolveDamage(
      [
        { amount: 10, type: "bludgeoning" },
        { amount: 6, type: "bludgeoning", nonlethal: true },
      ],
      defenses([entry(5, "—")]),
    );
    expect(out.final).toBe(11);
    expect(out.nonlethal).toBe(6);
  });

  it("zeroes nonlethal terms against nonlethal immunity", () => {
    const out = resolveDamage(
      [
        { amount: 4, type: "fire" },
        { amount: 9, type: "bludgeoning", nonlethal: true },
      ],
      effectImmune("nonlethalDamage"),
    );
    expect(out.final).toBe(4);
    expect(out.nonlethal).toBe(0);
    expect(out.reductions).toEqual([{ label: "Immune to nonlethal damage", absorbed: 9 }]);
  });

  it("does not let DR claim damage a tag immunity already zeroed", () => {
    const d: Defenses = { ...effectImmune("precisionDamage"), dr: [entry(10, "—")] };
    const out = resolveDamage(
      [
        { amount: 6, type: "weapon" },
        { amount: 14, type: "weapon", precision: true },
      ],
      d,
    );
    expect(out.final).toBe(0);
    expect(out.reductions).toEqual([
      { label: "Immune to precision damage", absorbed: 14 },
      { label: "DR 10/—", absorbed: 6 },
    ]);
  });

  it("ignores effect immunities that gate effects rather than damage", () => {
    const out = resolveDamage(
      [{ amount: 7, type: "weapon", precision: true }],
      effectImmune("criticalHits", "poison"),
    );
    expect(out.final).toBe(7);
  });
});

describe("nonlethal-only DR lines", () => {
  const nonlethalOnly = (total: number): DefenseEntry => ({
    total,
    qualifier: "—",
    nonlethalOnly: true,
    components: [],
  });

  it("reduces nonlethal damage and leaves lethal damage alone", () => {
    const d = defenses([nonlethalOnly(8)]);
    expect(resolveDamage([{ amount: 12, type: "bludgeoning", nonlethal: true }], d).final).toBe(4);
    expect(resolveDamage([{ amount: 12, type: "bludgeoning" }], d).final).toBe(12);
  });

  it("competes with ordinary DR as one more line, never stacking", () => {
    // Invulnerable Rager 8 (APG p. 18): DR 4/—, doubled to 8/— against
    // nonlethal damage. A nonlethal hit meets the 8, a lethal one the 4.
    const d = defenses([entry(4, "—"), nonlethalOnly(8)]);
    const nl = resolveDamage([{ amount: 12, type: "bludgeoning", nonlethal: true }], d);
    expect(nl.final).toBe(4);
    expect(nl.reductions).toEqual([{ label: "DR 8/— vs. nonlethal", absorbed: 8 }]);
    expect(resolveDamage([{ amount: 12, type: "bludgeoning" }], d).final).toBe(8);
  });

  it("absorbs only from the nonlethal part of a mixed hit", () => {
    // 6 lethal + 6 nonlethal. DR 4/— could absorb 4 of the 12; the
    // nonlethal-only 8 can reach only the 6 nonlethal, so it wins with 6.
    const out = resolveDamage(
      [
        { amount: 6, type: "slashing" },
        { amount: 6, type: "bludgeoning", nonlethal: true },
      ],
      defenses([entry(4, "—"), nonlethalOnly(8)]),
    );
    expect(out.final).toBe(6);
    expect(out.nonlethal).toBe(0);
    expect(out.terms.map((t) => t.final)).toEqual([6, 0]);
  });
});

describe("precision damage converted to nonlethal", () => {
  const resilientBody = (extra: Partial<Defenses> = {}): Defenses => ({
    dr: [],
    resistances: [],
    conversions: [{ qualifier: "precisionToNonlethal", components: [] }],
    ...extra,
  });

  it("moves the precision part of a hit to the nonlethal share", () => {
    const out = resolveDamage(
      [
        { amount: 8, type: "weapon" },
        { amount: 7, type: "weapon", precision: true },
      ],
      resilientBody(),
    );
    expect(out.final).toBe(15);
    expect(out.nonlethal).toBe(7);
    expect(out.terms[1]).toEqual({
      amount: 7,
      type: "weapon",
      precision: true,
      nonlethal: true,
      final: 7,
    });
  });

  it("lets nonlethal immunity drop the converted damage", () => {
    const out = resolveDamage(
      [{ amount: 7, type: "weapon", precision: true }],
      resilientBody({ effectImmunities: [{ qualifier: "nonlethalDamage", components: [] }] }),
    );
    expect(out.final).toBe(0);
  });
});
