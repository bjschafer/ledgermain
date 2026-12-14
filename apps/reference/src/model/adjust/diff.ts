/**
 * What an adjusted statblock changed, read off the pipeline's own output: the
 * base and the `applyAdjustments` result are compared field by field, so no
 * adjustment rule is restated here. Sources come from re-running the same
 * pipeline once per adjustment and noting which rows each one produces alone.
 *
 * Max hit points are the statblock's `hp`; damage taken never enters, so it
 * can't show up as a change.
 */

import type { Monster } from "@pf1/schema";

import { applyAdjustments } from "./apply.js";
import { flattenAttacks, parseAttackLine, renderAttack } from "./attackLine.js";
import type { AdjustNote, AdjustResult, StatblockAdjustment } from "./types.js";

export const DIFF_SECTIONS = ["Defense", "Abilities", "Movement", "Offense", "Other"] as const;
export type DiffSection = (typeof DIFF_SECTIONS)[number];

export interface DiffRow {
  /** Stable across runs on the same base, so rows from one source match the combined result's. */
  id: string;
  section: DiffSection;
  label: string;
  kind: "changed" | "added" | "removed";
  from?: string;
  to?: string;
  sources: string[];
}

export interface ByHandNote {
  text: string;
  sources: string[];
}

export interface StatblockChanges {
  rows: DiffRow[];
  /** Adjustments the numbers above could not absorb; the reader finishes these. */
  byHand: ByHandNote[];
}

type Row = Omit<DiffRow, "sources">;

const ABILITIES = [
  ["str", "Str"],
  ["dex", "Dex"],
  ["con", "Con"],
  ["int", "Int"],
  ["wis", "Wis"],
  ["cha", "Cha"],
] as const;

interface FieldSpec {
  field: keyof Monster;
  section: DiffSection;
  label: string;
  /** `list`: ", "/"; " separated items paired by name; `attacks`: a printed attack line; `text`: rendered HTML, reported without a diff. */
  shape: "scalar" | "list" | "attacks" | "text";
}

const FIELDS: readonly FieldSpec[] = [
  { field: "ac", section: "Defense", label: "AC", shape: "scalar" },
  { field: "touchAc", section: "Defense", label: "Touch AC", shape: "scalar" },
  { field: "flatFootedAc", section: "Defense", label: "Flat-footed AC", shape: "scalar" },
  { field: "acMods", section: "Defense", label: "AC breakdown", shape: "scalar" },
  { field: "hp", section: "Defense", label: "Max HP", shape: "scalar" },
  { field: "hd", section: "Defense", label: "Hit dice", shape: "scalar" },
  { field: "hpNote", section: "Defense", label: "HP note", shape: "scalar" },
  { field: "fort", section: "Defense", label: "Fort", shape: "scalar" },
  { field: "ref", section: "Defense", label: "Ref", shape: "scalar" },
  { field: "will", section: "Defense", label: "Will", shape: "scalar" },
  { field: "defensiveAbilities", section: "Defense", label: "Defensive abilities", shape: "list" },
  { field: "dr", section: "Defense", label: "DR", shape: "list" },
  { field: "immune", section: "Defense", label: "Immune", shape: "list" },
  { field: "resist", section: "Defense", label: "Resist", shape: "list" },
  { field: "sr", section: "Defense", label: "SR", shape: "scalar" },
  { field: "weaknesses", section: "Defense", label: "Weaknesses", shape: "list" },
  { field: "speed", section: "Movement", label: "Speed", shape: "list" },
  { field: "space", section: "Movement", label: "Space", shape: "scalar" },
  { field: "reach", section: "Movement", label: "Reach", shape: "scalar" },
  { field: "melee", section: "Offense", label: "Melee", shape: "attacks" },
  { field: "ranged", section: "Offense", label: "Ranged", shape: "attacks" },
  { field: "specialAttacks", section: "Offense", label: "Special attacks", shape: "list" },
  { field: "spellsHtml", section: "Offense", label: "Spell-like abilities", shape: "text" },
  { field: "cmb", section: "Offense", label: "CMB", shape: "scalar" },
  { field: "cmd", section: "Offense", label: "CMD", shape: "scalar" },
  { field: "init", section: "Other", label: "Init", shape: "scalar" },
  { field: "senses", section: "Other", label: "Senses", shape: "list" },
  { field: "skills", section: "Other", label: "Skills", shape: "list" },
  { field: "size", section: "Other", label: "Size", shape: "scalar" },
  { field: "creatureType", section: "Other", label: "Type", shape: "scalar" },
  { field: "subtypes", section: "Other", label: "Subtypes", shape: "list" },
  { field: "alignment", section: "Other", label: "Alignment", shape: "scalar" },
  { field: "aura", section: "Other", label: "Aura", shape: "scalar" },
  { field: "sq", section: "Other", label: "Special qualities", shape: "list" },
  { field: "specialAbilitiesHtml", section: "Other", label: "Special abilities", shape: "text" },
  { field: "cr", section: "Other", label: "CR", shape: "scalar" },
  { field: "xp", section: "Other", label: "XP", shape: "scalar" },
];

const str = (value: unknown): string | undefined =>
  value === undefined || value === null || value === "" ? undefined : String(value);

function scalarRow(spec: FieldSpec, from: string | undefined, to: string | undefined): Row[] {
  if (from === to) return [];
  return [
    {
      id: spec.field,
      section: spec.section,
      label: spec.label,
      kind: from === undefined ? "added" : to === undefined ? "removed" : "changed",
      from,
      to,
    },
  ];
}

/** Splits on ", " and "; " outside parentheses. */
function splitItems(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && (c === "," || c === ";") && text[i + 1] === " ") {
      items.push(text.slice(last, i));
      last = i + 2;
    }
  }
  items.push(text.slice(last));
  return items.map((s) => s.trim()).filter(Boolean);
}

/** An item's identity with its numbers blanked, so "acid 5" and "acid 10" are one entry. */
const itemKey = (item: string): string =>
  item
    .replace(/[+-]?\d+/g, "#")
    .replace(/\s+/g, " ")
    .toLowerCase();

/** Everything before an attack's first bonus or damage paren names it. */
const attackKey = (item: string): string =>
  item
    .replace(/\s*[+-]\d.*$/s, "")
    .replace(/\s*\(.*$/s, "")
    .toLowerCase();

/** Items keyed by name; a repeated key gets an occurrence suffix so nothing collapses. */
function keyed(items: readonly string[], keyOf: (item: string) => string): Map<string, string> {
  const map = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const item of items) {
    const base = keyOf(item);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    map.set(n === 1 ? base : `${base}~${n}`, item);
  }
  return map;
}

/** Items present on both sides pair up by key; the rest are added or removed. */
function pairedRows(
  spec: FieldSpec,
  oldItems: readonly string[],
  newItems: readonly string[],
  keyOf: (item: string) => string,
): Row[] {
  const before = keyed(oldItems, keyOf);
  const after = keyed(newItems, keyOf);
  const rows: Row[] = [];
  const row = (key: string, kind: Row["kind"], from?: string, to?: string): void => {
    rows.push({
      id: `${spec.field}:${key}`,
      section: spec.section,
      label: spec.label,
      kind,
      from,
      to,
    });
  };
  for (const [key, from] of before) {
    const to = after.get(key);
    if (to === undefined) row(key, "removed", from);
    else if (to !== from) row(key, "changed", from, to);
  }
  for (const [key, to] of after) if (!before.has(key)) row(key, "added", undefined, to);
  return rows;
}

function attackItems(line: string | undefined): string[] | null {
  if (line === undefined) return [];
  const parsed = parseAttackLine(line);
  return parsed ? flattenAttacks(parsed).map((a) => renderAttack(a).trim()) : null;
}

function attackRows(spec: FieldSpec, from: string | undefined, to: string | undefined): Row[] {
  if (from === to) return [];
  const oldItems = attackItems(from);
  const newItems = attackItems(to);
  if (!oldItems || !newItems) return scalarRow(spec, from, to);
  return pairedRows(spec, oldItems, newItems, attackKey);
}

/** Every value that differs between the base and the adjusted statblock, defenses first. */
export function diffStatblock(base: Monster, adjusted: Monster): Row[] {
  const rows: Row[] = [];

  for (const [key, label] of ABILITIES) {
    const from = base.abilityScores?.[key];
    const to = adjusted.abilityScores?.[key];
    if (from === to) continue;
    rows.push({
      id: `abilityScores:${key}`,
      section: "Abilities",
      label,
      kind: from === undefined ? "added" : to === undefined ? "removed" : "changed",
      from: from === undefined ? undefined : String(from),
      to: to === undefined ? undefined : String(to),
    });
  }

  for (const spec of FIELDS) {
    const a = base[spec.field];
    const b = adjusted[spec.field];
    if (spec.shape === "scalar") {
      rows.push(...scalarRow(spec, str(a), str(b)));
    } else if (spec.shape === "attacks") {
      rows.push(...attackRows(spec, str(a), str(b)));
    } else if (spec.shape === "text") {
      if (a !== b) {
        rows.push({
          id: spec.field,
          section: spec.section,
          label: spec.label,
          kind: a === undefined ? "added" : "changed",
          to: "see the statblock",
        });
      }
    } else {
      const items = (v: unknown): string[] =>
        Array.isArray(v) ? v.map(String) : typeof v === "string" ? splitItems(v) : [];
      rows.push(...pairedRows(spec, items(a), items(b), itemKey));
    }
  }

  const order = (r: Row): number => DIFF_SECTIONS.indexOf(r.section);
  return rows.sort((x, y) => order(x) - order(y));
}

function addSource(map: Map<string, string[]>, key: string, source: string): void {
  const list = map.get(key);
  if (!list) map.set(key, [source]);
  else if (!list.includes(source)) list.push(source);
}

/**
 * The combined `result` diffed against `base`, with each row and manual note
 * tagged with the adjustments that produce it on their own. A row no single
 * adjustment explains (two stacking into one value) keeps its place with no
 * source. `extraNotes` are caveats from outside the pipeline.
 */
export function explainAdjustments(
  base: Monster,
  adjustments: readonly StatblockAdjustment[],
  result: AdjustResult,
  extraNotes: readonly AdjustNote[] = [],
): StatblockChanges {
  const rowSources = new Map<string, string[]>();
  const noteSources = new Map<string, string[]>();
  for (const adjustment of adjustments) {
    const alone = applyAdjustments(base, [adjustment]);
    for (const row of diffStatblock(base, alone.monster)) {
      addSource(rowSources, row.id, adjustment.label);
    }
    for (const note of alone.notes) {
      if (note.severity === "manual") addSource(noteSources, note.text, adjustment.label);
    }
  }

  const rows = diffStatblock(base, result.monster).map((row) => ({
    ...row,
    sources: rowSources.get(row.id) ?? [],
  }));

  const byHand: ByHandNote[] = [];
  for (const note of [...result.notes, ...extraNotes]) {
    if (note.severity !== "manual" || byHand.some((n) => n.text === note.text)) continue;
    byHand.push({ text: note.text, sources: noteSources.get(note.text) ?? [] });
  }
  return { rows, byHand };
}
