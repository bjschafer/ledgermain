import { featPrereqEdges, type FeatPrerequisites } from "@pf1/schema";
import { describe, expect, it } from "bun:test";

import { dependentsOf, type FeatGraph } from "../src/shared/featGraph.js";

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

describe("dependentsOf", () => {
  const graph: FeatGraph = {
    v: 1,
    required: { a: ["b", "c"], c: ["d"] },
    anyOf: { a: ["e"] },
  };

  it("returns one hop, required dependents before any-one alternatives", () => {
    expect(dependentsOf(graph, "a")).toEqual([
      { id: "b", kind: "required" },
      { id: "c", kind: "required" },
      { id: "e", kind: "anyOf" },
    ]);
    expect(dependentsOf(graph, "c")).toEqual([{ id: "d", kind: "required" }]);
    expect(dependentsOf(graph, "d")).toEqual([]);
  });

  it("does not recurse, so a cycle in the data cannot hang", () => {
    const cycle: FeatGraph = { v: 1, required: { a: ["b"], b: ["a"] }, anyOf: {} };
    expect(dependentsOf(cycle, "a")).toEqual([{ id: "b", kind: "required" }]);
  });
});
