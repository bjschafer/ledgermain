import { loadRefData } from "@pf1/data-pipeline";
import { describe, expect, it } from "bun:test";

import { dependentStatus, featDependents } from "../src/model/featDependents.js";

const ref = loadRefData();
const dependents = featDependents(ref);

function featByName(name: string) {
  const feat = Object.values(ref.feats).find((f) => f.name === name);
  if (!feat) throw new Error(`no vendored feat named ${name}`);
  return feat;
}

function namesOf(name: string): string[] {
  return (dependents.get(featByName(name).id) ?? []).map((d) => d.name);
}

describe("feat dependents", () => {
  // PZO1110 p. 119 (Cleave), p. 124 (Great Cleave), p. 131 (Power Attack).
  it("hand-checks the Power Attack -> Cleave -> Great Cleave chain", () => {
    expect(namesOf("Power Attack")).toContain("Cleave");
    expect(namesOf("Cleave")).toContain("Great Cleave");
    // Great Cleave requires both Cleave and Power Attack, so it is a direct
    // dependent of each: the diamond the builder must not lose.
    expect(namesOf("Power Attack")).toContain("Great Cleave");
    expect(namesOf("Great Cleave")).toContain("Demonic Slaughter");
  });

  it("keeps an OR group's members as alternatives, not requirements", () => {
    const mastery = dependents
      .get(featByName("Catch Off-Guard").id)
      ?.find((d) => d.name === "Improvised Weapon Mastery");
    expect(mastery?.kind).toBe("anyOf");
    expect(
      dependents
        .get(featByName("Throw Anything").id)
        ?.find((d) => d.name === "Improvised Weapon Mastery")?.kind,
    ).toBe("anyOf");
    const cleave = dependents.get(featByName("Power Attack").id)?.find((d) => d.name === "Cleave");
    expect(cleave?.kind).toBe("required");
  });

  it("never lists a feat as its own dependent", () => {
    for (const feat of Object.values(ref.feats)) {
      expect((dependents.get(feat.id) ?? []).some((d) => d.id === feat.id)).toBe(false);
    }
  });
});

describe("dependentStatus", () => {
  it("states taken and granted feats by name", () => {
    expect(dependentStatus(undefined, true, false)).toEqual({ kind: "owned", text: "owned" });
    expect(dependentStatus(undefined, false, true)).toEqual({ kind: "granted", text: "granted" });
  });

  it("shows the first failing check before anything else", () => {
    expect(
      dependentStatus(
        {
          checks: [
            { label: "STR 13", met: false },
            { label: "BAB +1", met: true },
          ],
          softText: "Worshiper of Sarenrae.",
          bypassed: false,
        },
        false,
        false,
      ),
    ).toEqual({ kind: "unmet", text: "✗ STR 13" });
  });

  it("keeps unverifiable prose as a manual Check", () => {
    expect(
      dependentStatus(
        {
          checks: [{ label: "CHA 13", met: true }],
          softText: "Channel energy class feature.",
          bypassed: false,
        },
        false,
        false,
      ),
    ).toEqual({ kind: "manual", text: "Check: Channel energy class feature." });
  });

  it("marks a fully met dependent with a bare check", () => {
    expect(
      dependentStatus(
        { checks: [{ label: "STR 13", met: true }], softText: undefined, bypassed: false },
        false,
        false,
      ),
    ).toEqual({ kind: "met", text: "✓" });
  });

  it("reads a ranger's combat-style waiver as met, as the catalog's Add does", () => {
    expect(
      dependentStatus(
        { checks: [{ label: "DEX 13", met: false }], softText: undefined, bypassed: true },
        false,
        false,
      ),
    ).toEqual({ kind: "met", text: "✓ combat style" });
  });
});
