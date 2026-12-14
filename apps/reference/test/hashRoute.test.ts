/**
 * The summon route is a published deep-link contract (external callers build
 * these URLs), so its parsing is pinned here: additions only, no param renames,
 * unknown input degrades gracefully instead of erroring.
 */
import { describe, expect, it } from "bun:test";

import {
  detailHref,
  isPlainClick,
  parseHash,
  printHref,
  summonHref,
  type Route,
} from "../src/hooks/useHashRoute.js";
import { EMPTY_FILTER } from "../src/model/search.js";
import { collectionHref } from "../src/model/savedStore.js";
import { EMPTY_FACETS } from "../src/model/searchFacets.js";
import { parseSearchQuery, reconcileFilter, searchHref } from "../src/model/searchUrl.js";
import {
  collectionOriginState,
  readCollectionOrigin,
  readSnapshot,
  snapshotState,
} from "../src/model/searchHistory.js";
import { originState, readOrigin } from "../src/model/summonOrigin.js";

function summonRoute(hash: string): Extract<Route, { kind: "summon" }> {
  const route = parseHash(hash);
  if (route.kind !== "summon") throw new Error(`expected a summon route, got ${route.kind}`);
  return route;
}

describe("parseHash", () => {
  it("recognizes top-level pages and entries, with search as the fallback", () => {
    expect(parseHash("")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#/")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#/whats-new")).toEqual({ kind: "whats-new" });
    expect(parseHash("#/saved")).toEqual({ kind: "saved" });
    expect(parseHash("#/saved/tonight")).toEqual({ kind: "saved", collectionId: "tonight" });
    expect(parseHash("#/saved/tonight?x=1")).toEqual({ kind: "saved", collectionId: "tonight" });
    expect(parseHash("#/saved/a/b")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#/spells/fireball")).toEqual({
      kind: "detail",
      collection: "spells",
      id: "fireball",
    });
    expect(parseHash("#/not-a-collection/x")).toEqual({ kind: "search", filter: EMPTY_FILTER });
  });

  it("round-trips an opaque collection id through its own route", () => {
    expect(parseHash(collectionHref("tonight"))).toEqual({
      kind: "saved",
      collectionId: "tonight",
    });
    expect(parseHash(collectionHref("a/b c%"))).toEqual({
      kind: "saved",
      collectionId: "a/b c%",
    });
    expect(collectionHref("tonight")).toBe("#/saved/tonight");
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

  it("keeps an explicit empty feat list so remembered feats stay out of a chosen setup", () => {
    expect(summonHref("sm", 3, { feats: [] })).toBe("#/summon/sm/3?feats=");
    expect(summonRoute(summonHref("sm", 3, { feats: [] })).params.feats).toEqual([]);
    expect(summonHref("sm", 3, { feats: [], cl: 5 })).toBe("#/summon/sm/3?cl=5");
  });
});

describe("print route", () => {
  const printRoute = (hash: string) => {
    const route = parseHash(hash);
    if (route.kind !== "print") throw new Error(`expected a print route, got ${route.kind}`);
    return route;
  };

  it("parses a single entry with its caster level and card size", () => {
    expect(parseHash("#/print/spells/fireball?cl=7&size=a6")).toMatchObject({
      kind: "print",
      ref: { kind: "entry", collection: "spells", id: "fireball", cl: 7 },
      card: "a6",
    });
    expect(parseHash("#/print/rules/charge?s=movement-during-a-charge&size=letter")).toMatchObject({
      kind: "print",
      ref: {
        kind: "entry",
        collection: "rules",
        id: "charge",
        section: "movement-during-a-charge",
      },
      card: "letter",
    });
  });

  it("round-trips every print href shape", () => {
    const entry = { kind: "entry" as const, collection: "spells" as const, id: "fireball", cl: 7 };
    expect(printHref(entry)).toBe("#/print/spells/fireball?cl=7");
    expect(parseHash(printHref(entry, "index-card"))).toMatchObject({
      kind: "print",
      ref: { collection: "spells", id: "fireball", cl: 7 },
      card: "index-card",
    });

    const summon = {
      kind: "summon" as const,
      spell: "sm" as const,
      level: 5,
      creature: "dog",
      feats: ["augment-summoning"],
      template: "celestial",
      cl: 9,
      evo: ["bite"],
    };
    const href = printHref(summon, "half-letter");
    expect(href).toBe(
      "#/print/summon/sm/5?feats=augment-summoning&template=celestial&creature=dog&cl=9&evo=bite&size=half-letter",
    );
    expect(parseHash(href)).toMatchObject({
      kind: "print",
      ref: {
        kind: "summon",
        spell: "sm",
        level: 5,
        creature: "dog",
        feats: ["augment-summoning"],
        template: "celestial",
        cl: 9,
        evo: ["bite"],
      },
    });
  });

  it("keeps the card size optional so the type default applies", () => {
    expect(printRoute("#/print/rules/charge").card).toBeUndefined();
    expect(printRoute("#/print/spells/fireball?size=nonsense").card).toBeUndefined();
  });

  it("opens a saved collection by id only and retains the chosen paper size", () => {
    const ref = { kind: "collection", id: "tonight/backup" } as const;
    expect(printHref(ref, "a4")).toBe("#/print/collection/tonight%2Fbackup?size=a4");
    expect(printRoute(printHref(ref, "a4"))).toEqual({ kind: "print", ref, card: "a4" });
  });

  it("prints a summon roster when no creature is selected", () => {
    expect(printRoute("#/print/summon/sm/5?cl=9")).toMatchObject({
      ref: { kind: "summon", spell: "sm", level: 5, cl: 9, creature: undefined },
    });
  });

  it("falls back to search for malformed print links", () => {
    expect(parseHash("#/print")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#/print/nope/x")).toEqual({ kind: "search", filter: EMPTY_FILTER });
    expect(parseHash("#/print/collection/tonight/extra")).toEqual({
      kind: "search",
      filter: EMPTY_FILTER,
    });
    expect(parseHash("#/print/summon/xx/5?creature=dog")).toEqual({
      kind: "search",
      filter: EMPTY_FILTER,
    });
    expect(parseHash("#/print/summon/sm/12?creature=dog")).toEqual({
      kind: "search",
      filter: EMPTY_FILTER,
    });
  });
});

describe("search route", () => {
  const filterOf = (hash: string) => {
    const route = parseHash(hash);
    if (route.kind !== "search") throw new Error(`expected a search route, got ${route.kind}`);
    return route.filter;
  };

  it("reads the query and collection from the search root", () => {
    expect(filterOf("#/?q=fire+ball&c=spells")).toEqual({
      query: "fire ball",
      collection: "spells",
      facets: EMPTY_FACETS,
    });
    expect(filterOf("#?q=x").query).toBe("x");
    expect(filterOf("#/?q=%E2%9C%93%20%26%20%3D").query).toBe("\u2713 & =");
  });

  it("round-trips every facet and punctuation-heavy queries", () => {
    const filters = [
      { query: "nature's ally + 5-foot step?", collection: null, facets: EMPTY_FACETS },
      {
        query: "  spaced  ",
        collection: "spells" as const,
        facets: {
          ...EMPTY_FACETS,
          spells: {
            class: "summonerUnchained",
            level: 0,
            school: "abj",
            time: "swift",
            save: "none",
          } as const,
        },
      },
      {
        query: "",
        collection: "feats" as const,
        facets: { ...EMPTY_FACETS, feats: { ...EMPTY_FACETS.feats, type: "Item Creation" } },
      },
      {
        query: "undead",
        collection: "monsters" as const,
        facets: {
          ...EMPTY_FACETS,
          monsters: {
            crMin: "1/3",
            crMax: "10",
            type: "undead",
            size: "Medium",
            environment: "forest",
          } as const,
        },
      },
      {
        query: "#/summon?x=1",
        collection: "class-options" as const,
        facets: {
          ...EMPTY_FACETS,
          "class-options": { ...EMPTY_FACETS["class-options"], kind: "Rage Power" },
        },
      },
    ];
    for (const filter of filters) expect(filterOf(searchHref(filter))).toEqual(filter);
    expect(searchHref(EMPTY_FILTER)).toBe("#/");
  });

  it("writes parameters in a fixed order so equal searches share a URL", () => {
    const filter = {
      query: "fire",
      collection: "spells" as const,
      facets: {
        ...EMPTY_FACETS,
        spells: {
          class: "wizard",
          level: 3,
          school: "evo",
          time: "standard",
          save: "ref",
        } as const,
      },
    };
    expect(searchHref(filter)).toBe(
      "#/?q=fire&c=spells&class=wizard&level=3&school=evo&time=standard&save=ref",
    );
    expect(
      filterOf("#/?save=ref&time=standard&school=evo&level=3&class=wizard&c=spells&q=fire"),
    ).toEqual(filter);
  });

  it("drops invalid, misplaced and unknown values instead of failing", () => {
    expect(filterOf("#/?c=nonsense&q=a")).toEqual({
      query: "a",
      collection: null,
      facets: EMPTY_FACETS,
    });
    // Facets of a collection other than the selected one are ignored.
    expect(
      filterOf("#/?c=feats&level=3&class=wizard&type=combat&school=evo&time=swift&save=will")
        .facets,
    ).toEqual({
      ...EMPTY_FACETS,
      feats: { ...EMPTY_FACETS.feats, type: "Combat" },
    });
    expect(filterOf("#/?level=3&class=wizard&school=evo&time=swift&save=will").facets).toEqual(
      EMPTY_FACETS,
    );
    expect(filterOf("#/?c=spells&school=toString&time=never&save=unknown").facets).toEqual(
      EMPTY_FACETS,
    );
    for (const level of ["", "x", "10", "-1", "2.5", "1e1"]) {
      expect(filterOf(`#/?c=spells&level=${level}`).facets.spells.level).toBeNull();
    }
    expect(filterOf("#/?c=spells&class=%3Cb%3E").facets.spells.class).toBeNull();
    expect(filterOf("#/?c=feats&type=Nope").facets.feats.type).toBeNull();
    expect(filterOf("#/?q=%E0%A4%A&c=spells&future=thing").collection).toBe("spells");
  });

  it("clears facet values the loaded index does not know", () => {
    const stale = parseSearchQuery("c=spells&class=gone&level=2");
    const known = {
      classTags: ["wizard"],
      optionKinds: ["Rage Power"],
      itemSlots: ["ring"],
      optionClasses: [],
      featPrereqs: [],
    };
    expect(reconcileFilter(stale, known).facets.spells).toEqual({
      ...EMPTY_FACETS.spells,
      level: 2,
    });
    const fresh = parseSearchQuery("c=spells&class=wizard");
    expect(reconcileFilter(fresh, known)).toBe(fresh);
    const kind = parseSearchQuery("c=class-options&kind=Gone");
    expect(reconcileFilter(kind, known).facets["class-options"].kind).toBeNull();
  });

  it("clears a stale prerequisite and a class that cannot own the chosen kind", () => {
    const known = {
      classTags: [],
      optionKinds: ["Cavalier order"],
      itemSlots: [],
      optionClasses: ["cavalier", "samurai"],
      featPrereqs: ["power-attack"],
    };
    const stalePrereq = parseSearchQuery("c=feats&preq=gone&bab=4");
    expect(reconcileFilter(stalePrereq, known).facets.feats).toEqual({
      ...EMPTY_FACETS.feats,
      bab: 4,
    });
    const staleClass = parseSearchQuery("c=class-options&kind=Cavalier+order&class=witch&level=2");
    expect(reconcileFilter(staleClass, known).facets["class-options"]).toEqual({
      ...EMPTY_FACETS["class-options"],
      kind: "Cavalier order",
      level: 2,
    });
    const fresh = parseSearchQuery("c=feats&preq=power-attack&bab=4");
    expect(reconcileFilter(fresh, known)).toBe(fresh);
  });

  it("leaves detail section links and summon routes alone", () => {
    expect(parseHash("#/rules/charge?s=x&q=fire")).toEqual({
      kind: "detail",
      collection: "rules",
      id: "charge",
      section: "x",
    });
    expect(parseHash("#/summon/sm/3?q=fire&c=spells")).toMatchObject({
      kind: "summon",
      spell: "sm",
      level: 3,
    });
    expect(parseHash("#/whats-new?q=fire")).toEqual({ kind: "whats-new" });
  });

  it("reads a spell's caster level from ?cl, and nothing else's", () => {
    expect(parseHash("#/spells/fireball?cl=12")).toEqual({
      kind: "detail",
      collection: "spells",
      id: "fireball",
      cl: 12,
    });
    expect(parseHash("#/spells/fireball?s=x&cl=40&q=fire")).toMatchObject({ section: "x", cl: 40 });
    for (const bad of ["0", "41", "-3", "abc", ""]) {
      expect(parseHash(`#/spells/fireball?cl=${bad}`)).toEqual({
        kind: "detail",
        collection: "spells",
        id: "fireball",
      });
    }
    // A whole-number prefix is read the way the summon route reads it.
    expect(parseHash("#/spells/fireball?cl=12abc")).toMatchObject({ cl: 12 });
    // Only spells have a caster level to open at.
    expect(parseHash("#/feats/power-attack?cl=12")).toEqual({
      kind: "detail",
      collection: "feats",
      id: "power-attack",
    });
  });

  it("survives a malformed escape in a detail id", () => {
    expect(parseHash("#/spells/50%")).toEqual({ kind: "detail", collection: "spells", id: "50%" });
  });
});

describe("search history snapshot", () => {
  const snapshot = {
    href: "#/?q=fire&c=spells&school=evo&time=standard&save=ref",
    limit: 100,
    row: "spells/fireball/",
    rowTop: 120,
    focus: true,
    scrollY: 4000,
  };

  it("reads back what was stored for the same search", () => {
    expect(readSnapshot(snapshotState(snapshot), snapshot.href)).toEqual(snapshot);
  });

  it("ignores a snapshot from another search or a malformed state", () => {
    expect(readSnapshot(snapshotState(snapshot), "#/?q=ice")).toBeNull();
    expect(readSnapshot(null, "#/")).toBeNull();
    expect(readSnapshot("x", "#/")).toBeNull();
    expect(readSnapshot({ lmSearch: { ...snapshot, limit: "50" } }, snapshot.href)).toBeNull();
    expect(readSnapshot({ lmSearch: { ...snapshot, scrollY: NaN } }, snapshot.href)).toBeNull();
  });
});

it("restores a collection return to its ordered row, not a search snapshot", () => {
  const snapshot = {
    href: "#/saved/tonight",
    row: "entry/spells/fireball",
    rowTop: 175,
    focus: true,
    scrollY: 260,
  };
  const origin = { name: "Tonight", snapshot };
  expect(readCollectionOrigin(collectionOriginState(origin))).toEqual(origin);
  expect(readCollectionOrigin(snapshotState(snapshot))).toBeNull();
  expect(
    readCollectionOrigin(
      collectionOriginState({ ...origin, snapshot: { ...snapshot, href: "#/" } }),
    ),
  ).toBeNull();
});

describe("summon origin", () => {
  const origin = { href: "#/spells/summon-monster-iii", name: "Summon Monster III" };

  it("reads back the spell page a helper visit came from", () => {
    expect(readOrigin(originState(origin))).toEqual(origin);
  });

  it("ignores malformed or foreign state, so a fresh deep link keeps the summon landing", () => {
    expect(readOrigin(null)).toBeNull();
    expect(readOrigin("x")).toBeNull();
    expect(readOrigin({})).toBeNull();
    expect(readOrigin({ lmSummonFrom: { href: origin.href } })).toBeNull();
    expect(readOrigin({ lmSummonFrom: { ...origin, name: "" } })).toBeNull();
    expect(readOrigin({ lmSummonFrom: { ...origin, href: "https://example.com/" } })).toBeNull();
  });
});

describe("isPlainClick", () => {
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

  it("takes only an unmodified left click as an in-place navigation", () => {
    expect(isPlainClick(click)).toBe(true);
    expect(isPlainClick({ ...click, button: 1 })).toBe(false);
    expect(isPlainClick({ ...click, metaKey: true })).toBe(false);
    expect(isPlainClick({ ...click, ctrlKey: true })).toBe(false);
    expect(isPlainClick({ ...click, shiftKey: true })).toBe(false);
    expect(isPlainClick({ ...click, altKey: true })).toBe(false);
  });
});
