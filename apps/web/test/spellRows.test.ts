import { describe, expect, it } from "bun:test";

import {
  findGroup,
  groupFamilies,
  groupPrepared,
  metamagicSignature,
  variantKeyId,
  variantKeyOf,
  type GroupableRow,
} from "../src/model/spellRows.js";

function row(over: Partial<GroupableRow> & Pick<GroupableRow, "index" | "spellId">): GroupableRow {
  return {
    name: over.spellId,
    expended: false,
    cost: 1,
    slotLevel: 1,
    metamagic: [],
    ...over,
  };
}

describe("groupPrepared", () => {
  it("folds identical copies into one group and keeps every doc index", () => {
    const groups = groupPrepared([
      row({ index: 4, spellId: "clw", name: "Cure Light Wounds" }),
      row({ index: 0, spellId: "clw", name: "Cure Light Wounds" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.indices).toEqual([0, 4]);
    expect(groups[0]!.ready).toEqual([0, 4]);
    expect(groups[0]!.spent).toEqual([]);
  });

  it("splits ready from spent without losing which copy is which", () => {
    const [group] = groupPrepared([
      row({ index: 2, spellId: "clw", expended: true }),
      row({ index: 5, spellId: "clw" }),
    ]);
    expect(group!.ready).toEqual([5]);
    expect(group!.spent).toEqual([2]);
    expect(group!.indices).toEqual([2, 5]);
  });

  it("keeps a spent-only group, with nothing ready to cast", () => {
    const [group] = groupPrepared([row({ index: 1, spellId: "clw", expended: true })]);
    expect(group!.ready).toEqual([]);
    expect(group!.spent).toEqual([1]);
  });

  it("never merges copies with different metamagic", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "clw" }),
      row({ index: 1, spellId: "clw", slotLevel: 3, metamagic: [{ slug: "empower-spell" }] }),
      row({ index: 2, spellId: "clw" }),
    ]);
    expect(groups.map((g) => [g.variant.metamagic, g.indices])).toEqual([
      ["", [0, 2]],
      ["empower-spell", [1]],
    ]);
  });

  it("treats the same feats in a different order as one variant", () => {
    const groups = groupPrepared([
      row({
        index: 0,
        spellId: "fireball",
        slotLevel: 6,
        metamagic: [{ slug: "extend-spell" }, { slug: "empower-spell" }],
      }),
      row({
        index: 1,
        spellId: "fireball",
        slotLevel: 6,
        metamagic: [{ slug: "empower-spell" }, { slug: "extend-spell" }],
      }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.indices).toEqual([0, 1]);
  });

  it("separates a variable feat's different levels", () => {
    const groups = groupPrepared([
      row({
        index: 0,
        spellId: "x",
        slotLevel: 2,
        metamagic: [{ slug: "heighten-spell", levels: 1 }],
      }),
      row({
        index: 1,
        spellId: "x",
        slotLevel: 3,
        metamagic: [{ slug: "heighten-spell", levels: 2 }],
      }),
    ]);
    expect(groups).toHaveLength(2);
  });

  it("never merges across class, pool or effective level", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "x" }),
      row({ index: 1, spellId: "x", classTag: "druid" }),
      row({ index: 2, spellId: "x", kind: "domain" }),
      row({ index: 3, spellId: "x", kind: "normal" }),
      row({ index: 4, spellId: "x", slotLevel: 2 }),
    ]);
    const byIndex = groups.map((g) => g.indices);
    expect(byIndex).toHaveLength(4);
    expect(byIndex).toContainEqual([0, 3]);
    expect(byIndex).toContainEqual([1]);
    expect(byIndex).toContainEqual([2]);
    expect(byIndex).toContainEqual([4]);
  });

  it("orders groups by name with the plain spell first", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "b", name: "Bless" }),
      row({
        index: 1,
        spellId: "a",
        name: "Aid",
        slotLevel: 3,
        metamagic: [{ slug: "extend-spell" }],
      }),
      row({ index: 2, spellId: "a", name: "Aid", slotLevel: 2 }),
    ]);
    expect(groups.map((g) => g.indices)).toEqual([[2], [1], [0]]);
  });
});

describe("variant keys", () => {
  it("round-trips through JSON and resolves to the group against fresh rows", () => {
    const rows = [
      row({ index: 0, spellId: "clw" }),
      row({ index: 1, spellId: "clw", slotLevel: 3, metamagic: [{ slug: "empower-spell" }] }),
    ];
    const stored = JSON.parse(JSON.stringify(variantKeyOf(rows[1]!)));
    // Later the list is reordered and the plain copy was cast: the key still finds its group.
    const later = groupPrepared([
      row({ index: 7, spellId: "clw", slotLevel: 3, metamagic: [{ slug: "empower-spell" }] }),
      row({ index: 8, spellId: "clw", expended: true }),
    ]);
    expect(findGroup(later, stored)?.ready).toEqual([7]);
  });

  it("resolves to nothing when no copy matches", () => {
    const groups = groupPrepared([row({ index: 0, spellId: "clw" })]);
    expect(
      findGroup(groups, { kind: "normal", spellId: "clw", metamagic: "empower-spell" }),
    ).toBeUndefined();
  });

  it("omits an absent class tag and defaults the kind", () => {
    expect(variantKeyOf(row({ index: 0, spellId: "x" }))).toEqual({
      kind: "normal",
      spellId: "x",
      metamagic: "",
    });
    expect(variantKeyId(variantKeyOf(row({ index: 0, spellId: "x", classTag: "druid" })))).toBe(
      "druid|normal|x|",
    );
  });

  it("canonicalizes metamagic", () => {
    expect(metamagicSignature(undefined)).toBe("");
    expect(metamagicSignature([{ slug: "b" }, { slug: "a", levels: 2 }])).toBe("a:2+b");
  });
});

describe("groupFamilies", () => {
  it("nests metamagic variants under the plain spell, wherever their slot level lands", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "clw", name: "Cure Light Wounds" }),
      row({
        index: 1,
        spellId: "clw",
        name: "Cure Light Wounds",
        slotLevel: 3,
        metamagic: [{ slug: "empower-spell" }],
      }),
      row({ index: 2, spellId: "bless", name: "Bless" }),
    ]);
    const families = groupFamilies(groups);
    expect(families.map((f) => [f.head.indices, f.variants.map((v) => v.indices)])).toEqual([
      [[2], []],
      [[0], [[1]]],
    ]);
  });

  it("lets the first variant head a spell prepared only with metamagic", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "x", slotLevel: 2, metamagic: [{ slug: "extend-spell" }] }),
      row({ index: 1, spellId: "x", slotLevel: 3, metamagic: [{ slug: "silent-spell" }] }),
    ]);
    const [family] = groupFamilies(groups);
    expect(family!.head.variant.metamagic).toBe("extend-spell");
    expect(family!.variants).toHaveLength(1);
  });

  it("keeps different pools of one spell in separate families", () => {
    const groups = groupPrepared([
      row({ index: 0, spellId: "x" }),
      row({ index: 1, spellId: "x", kind: "domain" }),
    ]);
    expect(groupFamilies(groups)).toHaveLength(2);
  });
});
