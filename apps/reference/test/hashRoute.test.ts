/**
 * The summon route is a published deep-link contract (external callers build
 * these URLs), so its parsing is pinned here: additions only, no param renames,
 * unknown input degrades gracefully instead of erroring.
 */
import { describe, expect, it } from "bun:test";

import { detailHref, parseHash, summonHref, type Route } from "../src/hooks/useHashRoute.js";

function summonRoute(hash: string): Extract<Route, { kind: "summon" }> {
  const route = parseHash(hash);
  if (route.kind !== "summon") throw new Error(`expected a summon route, got ${route.kind}`);
  return route;
}

describe("parseHash", () => {
  it("recognizes top-level pages and entries, with search as the fallback", () => {
    expect(parseHash("")).toEqual({ kind: "search" });
    expect(parseHash("#/")).toEqual({ kind: "search" });
    expect(parseHash("#/whats-new")).toEqual({ kind: "whats-new" });
    expect(parseHash("#/spells/fireball")).toEqual({
      kind: "detail",
      collection: "spells",
      id: "fireball",
    });
    expect(parseHash("#/not-a-collection/x")).toEqual({ kind: "search" });
  });

  it("parses the rules contents page and a section deep link", () => {
    expect(parseHash("#/rules")).toEqual({ kind: "rules" });
    expect(parseHash("#/rules/charge?s=movement-during-a-charge")).toEqual({
      kind: "detail",
      collection: "rules",
      id: "charge",
      section: "movement-during-a-charge",
    });
    expect(parseHash(detailHref("rules", "abc", "use-a-scroll"))).toEqual({
      kind: "detail",
      collection: "rules",
      id: "abc",
      section: "use-a-scroll",
    });
  });

  it("parses the summon route at every depth", () => {
    expect(parseHash("#/summon")).toEqual({
      kind: "summon",
      spell: undefined,
      level: undefined,
      params: { feats: [], template: undefined, creature: undefined, cl: undefined, evo: [] },
    });
    expect(parseHash("#/summon/sm")).toMatchObject({
      kind: "summon",
      spell: "sm",
      level: undefined,
    });
    expect(parseHash("#/summon/sna/3")).toMatchObject({ kind: "summon", spell: "sna", level: 3 });
  });

  it("parses the full deep-link shape", () => {
    const route = parseHash(
      "#/summon/sm/5?feats=augment-summoning,superior-summoning&template=celestial&creature=dog_riding_dog",
    );
    expect(route).toEqual({
      kind: "summon",
      spell: "sm",
      level: 5,
      params: {
        feats: ["augment-summoning", "superior-summoning"],
        template: "celestial",
        creature: "dog_riding_dog",
        cl: undefined,
        evo: [],
      },
    });
  });

  it("carries Evolved Summoned Monster picks as a comma list, additive to the contract", () => {
    expect(summonRoute("#/summon/sm/3?evo=bite,claws").params.evo).toEqual(["bite", "claws"]);
    expect(summonRoute("#/summon/sm/3?evo=").params.evo).toEqual([]);
    const href = summonHref("sm", 3, { evo: ["bite", "improved-natural-armor"], creature: "dog" });
    expect(href).toBe("#/summon/sm/3?creature=dog&evo=bite%2Cimproved-natural-armor");
    expect(summonRoute(href).params.evo).toEqual(["bite", "improved-natural-armor"]);
  });

  it("degrades gracefully on junk instead of erroring", () => {
    expect(parseHash("#/summon/xx/5")).toMatchObject({ kind: "summon", spell: undefined });
    expect(parseHash("#/summon/sm/12")).toMatchObject({
      kind: "summon",
      spell: "sm",
      level: undefined,
    });
    expect(parseHash("#/summon/sm/abc")).toMatchObject({ kind: "summon", level: undefined });
    // Unknown query params are ignored, known ones still parse.
    expect(parseHash("#/summon/sm/1?future=thing&feats=augment-summoning")).toMatchObject({
      params: { feats: ["augment-summoning"] },
    });
    expect(summonRoute("#/summon/sm/1?cl=0").params.cl).toBeUndefined();
    expect(summonRoute("#/summon/sm/1?cl=banana").params.cl).toBeUndefined();
  });

  it("carries caster level when given", () => {
    expect(summonRoute("#/summon/sm/5?cl=9").params.cl).toBe(9);
    expect(summonRoute(summonHref("sm", 5, { cl: 9 })).params.cl).toBe(9);
  });

  it("round-trips the helper link a spell page builds", () => {
    const href = summonHref("sna", 4, { cl: 8 });
    expect(href).toBe("#/summon/sna/4?cl=8");
    expect(parseHash(href)).toEqual({
      kind: "summon",
      spell: "sna",
      level: 4,
      params: { feats: [], template: undefined, creature: undefined, cl: 8, evo: [] },
    });
  });

  it("round-trips through summonHref", () => {
    const href = summonHref("sm", 5, {
      feats: ["augment-summoning"],
      template: "celestial",
      creature: "dog",
    });
    expect(parseHash(href)).toEqual({
      kind: "summon",
      spell: "sm",
      level: 5,
      params: {
        feats: ["augment-summoning"],
        template: "celestial",
        creature: "dog",
        cl: undefined,
        evo: [],
      },
    });
    expect(summonHref()).toBe("#/summon");
    expect(summonHref("sna", 2)).toBe("#/summon/sna/2");
  });
});
