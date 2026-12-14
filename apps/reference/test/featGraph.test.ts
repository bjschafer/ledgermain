import { featPrereqEdges, type FeatPrerequisites } from "@pf1/schema";
import { describe, expect, it } from "bun:test";

import { decodeFeatGraph } from "../src/shared/featGraph.js";

const ref = (id: string) => ({ id, name: id, uuid: `uuid-${id}` });

const prereqs = (required: string[], groups: string[][] = []): FeatPrerequisites => ({
  abilities: [],
  feats: required.map(ref),
  ...(groups.length > 0 ? { featsAnyOf: groups.map((group) => group.map(ref)) } : {}),
  skills: [],
});

describe("featPrereqEdges", () => {
  it("flattens AND requirements and OR groups, keeping the kind", () => {
    expect(featPrereqEdges(prereqs(["a", "b"], [["c", "d"], ["e"]]))).toEqual([
      { id: "a", name: "a", kind: "required" },
      { id: "b", name: "b", kind: "required" },
      { id: "c", name: "c", kind: "anyOf" },
      { id: "d", name: "d", kind: "anyOf" },
      { id: "e", name: "e", kind: "anyOf" },
    ]);
  });

  it("never turns prose into an edge", () => {
    const p = prereqs(["a"]);
    p.prereqText = "Str 13, a, worshiper of Sarenrae.";
    expect(featPrereqEdges(p)).toEqual([{ id: "a", name: "a", kind: "required" }]);
  });
});

describe("reverse feat relationships", () => {
  it("follows immediate links without skipping a hop", () => {
    const { dependents } = decodeFeatGraph({
      v: 2,
      prerequisites: {
        cleave: { required: ["power-attack"] },
        "cleaving-finish": { required: ["cleave"] },
      },
    });
    expect(dependents.get("power-attack")).toEqual([{ id: "cleave", kind: "required" }]);
    expect(dependents.get("cleave")).toEqual([{ id: "cleaving-finish", kind: "required" }]);
  });

  it("lists each dependent once, even when a feat appears in two groups or is also mandatory", () => {
    const { dependents } = decodeFeatGraph({
      v: 2,
      prerequisites: {
        mastery: {
          required: ["a"],
          anyOf: [
            ["a", "b"],
            ["b", "c"],
          ],
        },
      },
    });
    expect(dependents.get("a")).toEqual([{ id: "mastery", kind: "required" }]);
    expect(dependents.get("b")).toEqual([{ id: "mastery", kind: "anyOf" }]);
    expect(dependents.get("c")).toEqual([{ id: "mastery", kind: "anyOf" }]);
  });
});
