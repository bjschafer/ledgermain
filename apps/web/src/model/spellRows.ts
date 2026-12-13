/**
 * Display rows for prepared spells. Identical, interchangeable copies are
 * grouped (`Cure Light Wounds 1/2 ready`) while the doc keeps one entry per
 * copy, so grouping never changes slot accounting: a cast or recover always
 * lands on one concrete index in `live.spells.prepared`.
 *
 * Pure and index-free at the edges. A {@link SpellVariantKey} is serializable
 * and says nothing about array positions, so something that outlives a render
 * (a pin, a saved recipe) can store one and resolve it against fresh groups.
 */

import type { AppliedMetamagic, PreparedSpell } from "@pf1/schema";

/**
 * Which kind of copy a prepared spell is. Two copies are interchangeable only
 * if every field matches; the slot level is derived from the others, so it is
 * not part of the key.
 */
export interface SpellVariantKey {
  /** Stored class tag (`PreparedSpell.classTag`): absent for the primary caster class. */
  classTag?: string;
  /** The slot pool the copy occupies. */
  kind: NonNullable<PreparedSpell["kind"]>;
  spellId: string;
  /** Canonical metamagic ({@link metamagicSignature}); `""` for the plain spell. */
  metamagic: string;
}

/** The fields of a prepared instance that decide which group it belongs to. */
export interface GroupableRow {
  /** Index into `doc.live.spells.prepared`. */
  index: number;
  spellId: string;
  name: string;
  expended: boolean;
  /** Normal slots one copy occupies (2 for an opposition-school spell). */
  cost: number;
  /** The slot level the copy occupies, metamagic and discounts included. */
  slotLevel: number;
  metamagic: readonly AppliedMetamagic[];
  kind?: PreparedSpell["kind"];
  classTag?: string;
}

/** Interchangeable copies of one spell, with the doc indices of each. */
export interface SpellGroup<R extends GroupableRow = GroupableRow> {
  /** Stable string form of `variant` ({@link variantKeyId}); not unique across slot levels. */
  key: string;
  variant: SpellVariantKey;
  slotLevel: number;
  name: string;
  /** Normal slots one copy occupies. */
  cost: number;
  /** Every copy's doc index, ascending. */
  indices: number[];
  /** Doc indices of the copies still ready, ascending. */
  ready: number[];
  /** Doc indices of the copies already cast, ascending. */
  spent: number[];
  /** The rows behind `indices`, same order. */
  rows: R[];
}

/** A spell and the metamagic variants of it that are listed beneath it. */
export interface SpellFamily<R extends GroupableRow = GroupableRow> {
  head: SpellGroup<R>;
  variants: SpellGroup<R>[];
}

/**
 * Canonical metamagic: feats sorted by slug, each `slug` or `slug:levels` for a
 * variable feat, joined with `+`. Equal for any two spellings of the same set.
 */
export function metamagicSignature(applied: readonly AppliedMetamagic[] | undefined): string {
  if (!applied || applied.length === 0) return "";
  return applied
    .map((a) => (a.levels === undefined ? a.slug : `${a.slug}:${a.levels}`))
    .sort()
    .join("+");
}

export function variantKeyOf(
  row: Pick<GroupableRow, "spellId" | "kind" | "classTag" | "metamagic">,
): SpellVariantKey {
  return {
    ...(row.classTag ? { classTag: row.classTag } : {}),
    kind: row.kind ?? "normal",
    spellId: row.spellId,
    metamagic: metamagicSignature(row.metamagic),
  };
}

/** Stable string form of a key, for map keys, React keys and DOM ids. */
export function variantKeyId(key: SpellVariantKey): string {
  return `${key.classTag ?? ""}|${key.kind}|${key.spellId}|${key.metamagic}`;
}

/**
 * The spell a variant belongs to, whatever its metamagic: class, pool and
 * spell. A transient choice that must survive editing the metamagic (arming a
 * free application before picking the feat) keys on this.
 */
export function spellKeyId(key: SpellVariantKey): string {
  return `${key.classTag ?? ""}|${key.kind}|${key.spellId}`;
}

export function sameVariant(a: SpellVariantKey, b: SpellVariantKey): boolean {
  return variantKeyId(a) === variantKeyId(b);
}

/**
 * Group interchangeable copies: same class, pool, spell, metamagic and slot
 * level. The result is ordered by spell name, the plain spell ahead of its
 * metamagic variants, then by slot level.
 */
export function groupPrepared<R extends GroupableRow>(rows: readonly R[]): SpellGroup<R>[] {
  const byId = new Map<string, SpellGroup<R>>();
  for (const row of rows) {
    const variant = variantKeyOf(row);
    const key = variantKeyId(variant);
    const id = `${key}@${row.slotLevel}`;
    let group = byId.get(id);
    if (!group) {
      group = {
        key,
        variant,
        slotLevel: row.slotLevel,
        name: row.name,
        cost: row.cost,
        indices: [],
        ready: [],
        spent: [],
        rows: [],
      };
      byId.set(id, group);
    }
    group.indices.push(row.index);
    group.rows.push(row);
    (row.expended ? group.spent : group.ready).push(row.index);
  }
  const groups = [...byId.values()];
  for (const g of groups) {
    g.indices.sort((a, b) => a - b);
    g.ready.sort((a, b) => a - b);
    g.spent.sort((a, b) => a - b);
    g.rows.sort((a, b) => a.index - b.index);
  }
  return groups.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      a.variant.metamagic.localeCompare(b.variant.metamagic) ||
      a.slotLevel - b.slotLevel,
  );
}

/** The group a stored key now resolves to, or `undefined` when no copy matches. */
export function findGroup<R extends GroupableRow>(
  groups: readonly SpellGroup<R>[],
  key: SpellVariantKey,
): SpellGroup<R> | undefined {
  const id = variantKeyId(key);
  return groups.find((g) => g.key === id);
}

/**
 * Nest metamagic variants under their spell. The plain group heads the family
 * when there is one; with only variants prepared the first (by name, then
 * slot level) heads it. Families keep the input order of their heads.
 */
export function groupFamilies<R extends GroupableRow>(
  groups: readonly SpellGroup<R>[],
): SpellFamily<R>[] {
  const bySpell = new Map<string, SpellGroup<R>[]>();
  for (const g of groups) {
    const id = spellKeyId(g.variant);
    (bySpell.get(id) ?? bySpell.set(id, []).get(id)!).push(g);
  }
  return [...bySpell.values()].map((members) => {
    const plainAt = members.findIndex((g) => g.variant.metamagic === "");
    const headAt = plainAt >= 0 ? plainAt : 0;
    return {
      head: members[headAt]!,
      variants: members.filter((_, i) => i !== headAt),
    };
  });
}

/** Copies still ready across a family: its head and every variant. */
export function familyReady<R extends GroupableRow>(family: SpellFamily<R>): number {
  return family.variants.reduce((n, g) => n + g.ready.length, family.head.ready.length);
}
