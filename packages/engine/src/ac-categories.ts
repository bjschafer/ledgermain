/**
 * The vocabulary for `Change.acCategories` — a bonus scoped to a category of
 * attacks rather than to AC as a whole. Mirrors `maneuver-categories.ts`'s
 * flat shape: no parent graph (no key here is a special case of another), and
 * no equivalent of `SaveCategory.saves`. Each key hangs its line off exactly
 * one AC: normal by default, touch for a key marked `against: "touch"` (see
 * `ArmorClass.conditionals`/`touchConditionals`). Flat-footed takes no lines.
 *
 * Unlike the save/maneuver vocabularies, several keys here name a property of
 * the ATTACKER (giants, aberrations) rather than of the roll. The save-note
 * and maneuver-note tables exclude opponent-type scopes because their
 * vocabularies carry no such axis — but for AC the attacker-subtype scope IS
 * the dominant published shape (dwarf/gnome Defensive Training and its many
 * alternate-trait variants), so this vocabulary carries the axis on purpose
 * rather than leaving the whole family prose.
 *
 * `label` is player-facing copy shown on the sheet, so it stays terse — see
 * `SaveCategory.label`'s doc comment for the sizing constraint that applies
 * here too.
 */

import type { ConditionalTotal } from "@pf1/schema";

import { resolveStack, type TypedModifier } from "./stacking.js";

export interface AcCategory {
  /** Player-facing label. Terse — it renders under a stat seal. */
  label: string;
  /**
   * Set for an attack shape that targets touch AC (rays, incorporeal touch),
   * whose line hangs off touch AC instead of normal AC.
   */
  against?: "touch";
}

export const AC_CATEGORIES: Readonly<Record<string, AcCategory>> = {
  // Attack-shape categories: a property of the incoming attack itself.
  traps: { label: "traps" },
  aoo: { label: "AoOs" },
  charge: { label: "charging foes" },
  melee: { label: "melee" },

  // Touch-attack shapes: the bonus only ever applies against a touch attack,
  // so its line hangs off touch AC.
  incorporeal: { label: "incorporeal", against: "touch" },
  rays: { label: "rays", against: "touch" },

  // Attacker-type categories: a property of who is attacking. See the module
  // doc comment for why AC carries this axis when saves/maneuvers don't.
  // Each key is a published Defensive Training-family scope; a type nothing
  // promotes to earns no key.
  giants: { label: "giants" },
  aberrations: { label: "aberrations" },
  animals: { label: "animals" },

  // Attacker-alignment categories: a bonus against attacks from creatures of
  // that alignment (Elf Vigilance's "+2 dodge bonus to AC against attacks by
  // chaotic creatures"), not a subtype-plus-type intersection (an "evil
  // outsiders"-scoped note is narrower than this key alone and stays prose —
  // see `vendored-trait-ac-notes.ts`).
  evil: { label: "evil" },
  good: { label: "good" },
  lawful: { label: "lawful" },
  chaotic: { label: "chaotic" },
};

/**
 * Display order for merged category lists, so a multi-category line always
 * reads in the same order regardless of the order the Changes were
 * collected in.
 */
export const AC_CATEGORY_ORDER: readonly string[] = Object.keys(AC_CATEGORIES);

export function acCategoryLabel(key: string): string {
  return AC_CATEGORIES[key]?.label ?? key;
}

/**
 * An AC modifier that may be scoped to {@link AC_CATEGORIES} keys.
 * `stackCategory` is `computeAc`'s stacking bucket (dodge/deflection/generic
 * for a bare-`ac` modifier — its `categoryFor`), NOT an {@link AC_CATEGORIES}
 * key; the two axes are unrelated and both unavoidably called "category".
 */
export interface ScopedAcModifier extends TypedModifier {
  stackCategory: string;
  /**
   * When set, this modifier is excluded from AC's headline totals and
   * contributes only to those categories' conditional totals.
   */
  acCategories?: readonly string[];
}

/**
 * Situational AC totals, one per distinct value — the AC counterpart of
 * `maneuverConditionalTotals`, with one structural difference: AC's headline
 * is not one flat stack but a sum of per-(stackCategory|type) stacks (see
 * `computeAc`), so each conditional total is `headline` plus the DELTA each
 * affected stacking group gains when the scoped modifiers join it. That keeps
 * typed collision exact — a scoped +2 insight bonus over an unconditional +1
 * insight bonus moves the line by +1, not +2 — without re-running the parts
 * of `computeAc` (worn-piece enhancement pairing, max-Dex caps) that a
 * bare-`ac` scoped modifier can never touch: scoped modifiers only ever land
 * in the dodge/deflection/generic buckets, never armor/shield/natural.
 *
 * `against` picks which AC's categories to total, and `headline` is that AC.
 * `unconditional` is that AC's own candidate list (members of unaffected
 * groups are simply never consulted); `scoped` is every category-scoped
 * modifier held out of the headlines.
 */
export function acConditionalTotals(
  against: "normal" | "touch",
  headline: number,
  unconditional: readonly ScopedAcModifier[],
  scoped: readonly ScopedAcModifier[],
): ConditionalTotal[] {
  if (scoped.length === 0) return [];

  // Only a category some modifier actually NAMES earns a line.
  const named = new Set(scoped.flatMap((m) => m.acCategories ?? []));

  const byTotal = new Map<number, string[]>();
  for (const key of AC_CATEGORY_ORDER) {
    if (!named.has(key)) continue;
    if ((AC_CATEGORIES[key]!.against ?? "normal") !== against) continue;
    const forCategory = scoped.filter((m) => m.acCategories?.includes(key));
    if (forCategory.length === 0) continue;

    const byGroup = new Map<string, ScopedAcModifier[]>();
    for (const m of forCategory) {
      const groupKey = `${m.stackCategory}|${m.type}`;
      const bucket = byGroup.get(groupKey);
      if (bucket) bucket.push(m);
      else byGroup.set(groupKey, [m]);
    }

    let delta = 0;
    for (const [groupKey, groupScoped] of byGroup) {
      const base = unconditional.filter((m) => `${m.stackCategory}|${m.type}` === groupKey);
      const before = base.length > 0 ? resolveStack(base as TypedModifier[]).total : 0;
      const after = resolveStack([...base, ...groupScoped] as TypedModifier[]).total;
      delta += after - before;
    }

    const conditionalTotal = headline + delta;
    // A category that resolves to the headline total says nothing.
    if (conditionalTotal === headline) continue;
    const bucket = byTotal.get(conditionalTotal);
    if (bucket) bucket.push(key);
    else byTotal.set(conditionalTotal, [key]);
  }

  return [...byTotal.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([conditionalTotal, categories]) => ({
      total: conditionalTotal,
      categories,
      labels: categories.map(acCategoryLabel),
    }));
}
