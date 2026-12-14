import { describe, expect, it } from "bun:test";

import { hasPrintReturn, markPrintReturn, takePrintReturn } from "../src/model/printReturn.js";
import {
  lowerTiersHolding,
  summonScrollAction,
  templateChoiceUnresolved,
} from "../src/model/summonView.js";

describe("summonScrollAction", () => {
  it("brings a creature into view when one is selected or arrived with", () => {
    expect(summonScrollAction(undefined, "ape_gorilla")).toBe("reveal-creature");
    expect(summonScrollAction("ape_gorilla", "cat_leopard")).toBe("reveal-creature");
    expect(summonScrollAction(null, "ape_gorilla")).toBe("reveal-creature");
  });

  it("leaves the page alone for edits that keep the same creature", () => {
    // A feat or condition toggle, a CL keystroke or a template pick rewrites the query only.
    expect(summonScrollAction("ape_gorilla", "ape_gorilla")).toBe("none");
  });

  it("hands the reader back to the list when the creature is cleared", () => {
    expect(summonScrollAction("ape_gorilla", undefined)).toBe("restore-list");
  });

  it("does nothing on arrival with no creature or while none is open", () => {
    expect(summonScrollAction(null, undefined)).toBe("none");
    expect(summonScrollAction(undefined, undefined)).toBe("none");
  });
});

describe("lowerTiersHolding", () => {
  it("lists the folded tiers that hold the creature, nothing for the top list", () => {
    // Ape is printed on Summon Monster III only.
    expect(lowerTiersHolding("sm", 3, "ape_gorilla", [])).toEqual([]);
    expect(lowerTiersHolding("sm", 5, "ape_gorilla", [])).toEqual([3]);
    expect(lowerTiersHolding("sm", 2, "ape_gorilla", [])).toEqual([]);
  });

  it("finds a creature inside a cast-time variant row", () => {
    expect(lowerTiersHolding("sm", 3, "air_elemental--small_air_elemental", [])).toEqual([2]);
  });

  it("counts an unlocked alignment list, and only an unlocked one", () => {
    // Faun is on the Summon Good Monster II list and no standard one.
    expect(lowerTiersHolding("sm", 3, "faun", [])).toEqual([]);
    expect(lowerTiersHolding("sm", 3, "faun", ["good"])).toEqual([2]);
  });

  it("returns nothing for an id the lists do not carry", () => {
    expect(lowerTiersHolding("sm", 9, "not_a_creature", ["good", "evil"])).toEqual([]);
  });
});

describe("templateChoiceUnresolved", () => {
  const base = { templated: true, forced: false, picked: false, optionCount: 2 };

  it("flags an asterisked row with no template picked", () => {
    expect(templateChoiceUnresolved(base)).toBe(true);
  });

  it("is resolved once a template is picked or the row prints its own", () => {
    expect(templateChoiceUnresolved({ ...base, picked: true })).toBe(false);
    expect(templateChoiceUnresolved({ ...base, forced: true })).toBe(false);
  });

  it("never treats an optional template as an open question", () => {
    expect(templateChoiceUnresolved({ ...base, templated: false })).toBe(false);
    expect(templateChoiceUnresolved({ ...base, optionCount: 0 })).toBe(false);
  });
});

describe("hasPrintReturn", () => {
  it("peeks at a pending print return without consuming it", () => {
    const href = "#/summon/sm/3?creature=ape_gorilla";
    markPrintReturn({ href, scrollY: 420 });
    expect(hasPrintReturn(href)).toBe(true);
    expect(hasPrintReturn("#/summon/sm/4")).toBe(false);
    expect(takePrintReturn(href)).toBe(420);
    expect(hasPrintReturn(href)).toBe(false);
  });
});
