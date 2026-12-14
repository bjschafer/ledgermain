/**
 * The print route's pure half: paper sizes, the ordered card plan, and the
 * rules-section slice. The view (`components/PrintPage.tsx`) owns fetching and
 * the DOM; everything decidable from the route and the loaded entries lives
 * here so it can be tested without a browser.
 */

import type { CollectionId } from "../shared/collections.js";
import { COLLECTION_BADGE } from "../shared/collections.js";
import type { SavedRef } from "./savedStore.js";

export const CARD_SIZES = ["half-letter", "a6", "index-card", "letter", "a4"] as const;

export type CardSize = (typeof CARD_SIZES)[number];

/** One paper size: the `@page` rule and the on-screen preview both read it. */
export interface CardSizeSpec {
  id: CardSize;
  /** Short name for the picker. */
  label: string;
  width: string;
  height: string;
  /** Width over height, unitless, for the preview's `aspect-ratio`. */
  ratio: number;
  /** `@page` margin and the preview's padding. */
  margin: string;
  /** Type scale for this paper; a 3×5 card cannot carry half-letter text. */
  fontSize: string;
}

export const CARD_SIZE_SPECS: Record<CardSize, CardSizeSpec> = {
  "half-letter": {
    id: "half-letter",
    label: "Half letter",
    width: "5.5in",
    height: "8.5in",
    ratio: 5.5 / 8.5,
    margin: "10mm",
    fontSize: "12px",
  },
  a6: {
    id: "a6",
    label: "A6",
    width: "105mm",
    height: "148mm",
    ratio: 105 / 148,
    margin: "8mm",
    fontSize: "11px",
  },
  "index-card": {
    id: "index-card",
    label: "Index card",
    width: "3in",
    height: "5in",
    ratio: 3 / 5,
    margin: "5mm",
    fontSize: "10.5px",
  },
  letter: {
    id: "letter",
    label: "Letter",
    width: "8.5in",
    height: "11in",
    ratio: 8.5 / 11,
    margin: "15mm",
    fontSize: "13px",
  },
  a4: {
    id: "a4",
    label: "A4",
    width: "210mm",
    height: "297mm",
    ratio: 210 / 297,
    margin: "15mm",
    fontSize: "13px",
  },
};

export function isCardSize(value: string | null | undefined): value is CardSize {
  return value !== null && value !== undefined && (CARD_SIZES as readonly string[]).includes(value);
}

/** The entry a print view should render. */
export type PrintRef =
  | {
      kind: "entry";
      collection: CollectionId;
      id: string;
      /** `data-section` id to cut a rules page down to. */
      section?: string;
      /** Spell caster level the reader had dialed in. */
      cl?: number;
    }
  | {
      kind: "summon";
      spell: "sm" | "sna";
      level: number;
      /** A monsters.json id; absent for the spell's roster. */
      creature?: string;
      /** Feat slugs ticked in the helper, in URL order. */
      feats: readonly string[];
      template?: string;
      cl?: number;
      evo: readonly string[];
    };

export type PrintTarget = PrintRef | { kind: "collection"; id: string };

export function printRefForSaved(ref: SavedRef): PrintRef | null {
  if (ref.kind === "entry")
    return { kind: "entry", collection: ref.collection, id: ref.id, section: ref.section };
  if (ref.spell === undefined || ref.level === undefined) return null;
  return { ...ref.params, kind: "summon", spell: ref.spell, level: ref.level };
}

/** What identifies the loaded entry, independent of print-only options like size. */
export function printRefKey(ref: PrintRef): string {
  return ref.kind === "entry"
    ? `entry:${ref.collection}/${ref.id}`
    : `summon:${ref.spell}/${ref.level}/${ref.creature}`;
}

/** "a spell with id \"fireball\"" for a miss notice. */
export function printRefLabel(ref: PrintRef): string {
  if (ref.kind === "summon")
    return ref.creature ? `the creature "${ref.creature}"` : "the summon list";
  const label =
    ref.collection === "armors" ? "armor entry" : COLLECTION_BADGE[ref.collection].toLowerCase();
  const article = /^[aeiou]/.test(label) ? "an" : "a";
  return `${article} ${label} with id "${ref.id}"`;
}

/**
 * Rules and class-option pages are Letter documents; everything else starts as
 * a half-letter card, which the reader can change in the toolbar.
 */
export function defaultCardSize(ref: PrintTarget): CardSize {
  if (ref.kind === "entry" && (ref.collection === "rules" || ref.collection === "class-options")) {
    return "letter";
  }
  return "half-letter";
}

export function resolveCardSize(ref: PrintTarget, requested: CardSize | undefined): CardSize {
  return requested ?? defaultCardSize(ref);
}

/** The page rule the picker writes: paper size and margin for the print dialog. */
export function pageRule(card: CardSize): string {
  const spec = CARD_SIZE_SPECS[card];
  return `@page { size: ${spec.width} ${spec.height}; margin: ${spec.margin}; }`;
}

/** The preview's paper variables, set inline so the sizes live only in the spec table. */
export function paperStyle(card: CardSize): Record<string, string> {
  const spec = CARD_SIZE_SPECS[card];
  return {
    "--paper-w": spec.width,
    "--paper-ratio": String(spec.ratio),
    "--paper-pad": spec.margin,
    "--paper-font": spec.fontSize,
  };
}

export interface PlannedCard<E> {
  ref: PrintRef;
  entry: E;
}

export interface PrintPlan<E> {
  /** Printable refs, in the order they were asked for. */
  cards: PlannedCard<E>[];
  /** Refs whose entry could not be loaded, in order, so the reader learns what is missing. */
  misses: PrintRef[];
}

/**
 * Pair an ordered ref list with loaded entries. `lookup` returns `null` for a
 * stale or hand-edited id; the order of both output lists follows the input.
 */
export function planCards<E>(
  refs: readonly PrintRef[],
  lookup: (ref: PrintRef) => E | null | undefined,
): PrintPlan<E> {
  const cards: PlannedCard<E>[] = [];
  const misses: PrintRef[] = [];
  for (const ref of refs) {
    const entry = lookup(ref);
    if (entry === null || entry === undefined) misses.push(ref);
    else cards.push({ ref, entry });
  }
  return { cards, misses };
}

/**
 * The `data-section` markers the rules transform stamps on headings and run-in
 * heads, with their positions. Mirrors the pipeline's own scanner: a heading
 * element or a run-in `<p>`, whichever comes first.
 */
const SECTION_MARK =
  /<h([2-4]) data-section="([^"]+)">[\s\S]*?<\/h\1>|<p data-section="([^"]+)">[\s\S]*?<\/p>/g;

interface SectionMark {
  id: string;
  start: number;
  /** Heading depth: h2 = 2, h3 = 3, h4 = 4, a run-in `<p>` head = 5. */
  rank: number;
}

function sectionMarks(html: string): SectionMark[] {
  const marks: SectionMark[] = [];
  for (const match of html.matchAll(SECTION_MARK)) {
    marks.push({
      id: match[2] ?? match[3]!,
      start: match.index!,
      rank: match[1] ? Number(match[1]) : 5,
    });
  }
  return marks;
}

export interface RuleSlice {
  html: string;
  /** True when `section` was found and the page was cut down to it. */
  sliced: boolean;
}

/**
 * One rules section with everything nested under it: from its own stamp to the
 * next stamp of the same or a higher rank, so "Skill Unlocks" keeps its 5/10/15
 * rank entries. A page whose section id no longer exists prints whole rather
 * than blank, the same way the live page opens at the top for an unknown `?s=`.
 */
export function sliceRuleHtml(html: string, section?: string): RuleSlice {
  if (!section) return { html, sliced: false };
  const marks = sectionMarks(html);
  const index = marks.findIndex((mark) => mark.id === section);
  if (index === -1) return { html, sliced: false };
  const own = marks[index]!;
  const end = marks.slice(index + 1).find((mark) => mark.rank <= own.rank)?.start ?? html.length;
  return { html: html.slice(own.start, end).trim(), sliced: true };
}
