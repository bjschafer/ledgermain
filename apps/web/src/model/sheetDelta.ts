/**
 * Before/after projections for a candidate build change: add a feat, equip a
 * belt, type a new ability score. The candidate is built by the SAME transition
 * the commit uses, then both documents go through `compute()`, so the preview
 * can never disagree with what applying the choice would do.
 *
 * Nothing here mutates, saves, spends or grants: the transition is a pure doc
 * edit and the result is thrown away after the comparison.
 */
import { compute, deriveResourcePools, type DerivedResourcePool } from "@pf1/engine";
import type {
  AbilityId,
  AcComponent,
  CharacterDoc,
  ConditionalTotal,
  DerivedSheet,
  ModifierComponent,
  RefData,
} from "@pf1/schema";

import { ABILITY_ABBR, capitalizeFirst, SAVE_NAMES, signed, skillName } from "./names.js";

/** How many changed lines the panel shows before collapsing the rest into "N more". */
export const DELTA_LINE_CAP = 8;

/** Modifiers a candidate added or removed on one stat, for the tap-to-expand view. */
export interface DeltaComponents {
  added: ModifierComponent[];
  removed: ModifierComponent[];
}

/** One changed line in sheet order. `before`/`after` are display strings. */
export interface DeltaLine {
  /** Stable identity: `ability:str`, `skill:perception`, `weapon:0:attack`, ... */
  key: string;
  label: string;
  before: string;
  after: string;
  /** Extra context after the arrow, e.g. `mod +3 → +4` or `dmg +4 → +5`. */
  detail?: string;
  components?: DeltaComponents;
}

/** A candidate bonus that lost the stacking contest, and the source that beat it. */
export interface SuppressedBonus {
  /** Human label of the stat it targeted, e.g. "STR". */
  stat: string;
  source: string;
  type: string;
  value: number;
  by?: { source: string; value: number };
}

export interface SheetDiff {
  lines: DeltaLine[];
  suppressed: SuppressedBonus[];
}

export type PreviewStatus =
  | "changed"
  | "suppressed"
  | "no-change"
  | "rules-text"
  | "missing-input"
  | "prereq";

/**
 * What the caller knows about the candidate that the two sheets cannot say.
 * Feat rows and gear pickers supply these; ability drafts leave them empty and
 * fall back to the numeric diff alone.
 */
export interface PreviewHints {
  /** First unmet structured prerequisite, e.g. "Dodge". */
  prereq?: string;
  /** Why there is no number yet, e.g. "Pick a weapon to see the numbers". */
  missingInput?: string;
  /** The candidate carries prose only, no numeric effect at all. */
  rulesTextOnly?: boolean;
  /** Overrides the generic no-change sentence. */
  noChange?: string;
}

export interface SheetPreview {
  candidate: CharacterDoc;
  before: DerivedSheet;
  after: DerivedSheet;
  /** Capped changed lines, in sheet order. */
  lines: DeltaLine[];
  /** Changed lines beyond {@link lines}. */
  hidden: number;
  suppressed: SuppressedBonus[];
  status: PreviewStatus;
  /** The one-sentence outcome shown when there are no lines. */
  message?: string;
  /** A suppression footnote shown alongside lines. */
  note?: string;
}

export interface PreviewOptions {
  cap?: number;
  /** The current sheet, when the caller already has it; computed otherwise. */
  before?: DerivedSheet;
}

/**
 * Compute the candidate document with `transition` and diff its sheet against
 * the current one. Resource-pool maxima are appended after the sheet lines
 * because `compute()` does not carry them.
 */
export function previewDoc(
  doc: CharacterDoc,
  refData: RefData,
  transition: (doc: CharacterDoc) => CharacterDoc,
  hints: PreviewHints = {},
  opts: PreviewOptions = {},
): SheetPreview {
  const before = opts.before ?? compute(doc, refData);
  const candidate = transition(doc);
  const after = candidate === doc ? before : compute(candidate, refData);

  const diff = diffSheets(before, after);
  const poolLines =
    candidate === doc
      ? []
      : diffPools(
          deriveResourcePools(doc, refData, before.abilities, before.abilityDCs),
          deriveResourcePools(candidate, refData, after.abilities, after.abilityDCs),
        );
  // Headline totals first: a save item moves three "vs" lines per save, which
  // would otherwise push Will past the cap.
  const isSituational = (line: DeltaLine) => line.key.includes(":conditional:");
  const allLines = [
    ...diff.lines.filter((line) => !isSituational(line)),
    ...poolLines,
    ...diff.lines.filter(isSituational),
  ];

  const cap = opts.cap ?? DELTA_LINE_CAP;
  const lines = allLines.slice(0, cap);
  const hidden = Math.max(0, allLines.length - lines.length);

  let status: PreviewStatus;
  let message: string | undefined;
  let note: string | undefined;
  if (hints.prereq) {
    status = "prereq";
    message = `Prereqs not met: ${hints.prereq}`;
  } else if (allLines.length > 0) {
    status = "changed";
    note = diff.suppressed.length > 0 ? suppressionNote(diff.suppressed[0]!) : undefined;
  } else if (hints.missingInput) {
    status = "missing-input";
    message = hints.missingInput;
  } else if (diff.suppressed.length > 0) {
    status = "suppressed";
    message = suppressionSentence(diff.suppressed[0]!);
  } else if (hints.rulesTextOnly) {
    status = "rules-text";
    message = "No number changes (rules text only)";
  } else {
    status = "no-change";
    message = hints.noChange ?? "No number changes";
  }

  return {
    candidate,
    before,
    after,
    lines,
    hidden,
    suppressed: diff.suppressed,
    status,
    message,
    note,
  };
}

/**
 * The changed rows between two derived sheets, keyed by identity rather than
 * array position: skills by `SkillId`, pools by id, conditionals by category,
 * weapons by name. Covers the headline sheet order the preview follows.
 */
export function diffSheets(before: DerivedSheet, after: DerivedSheet): SheetDiff {
  const lines: DeltaLine[] = [];
  const suppressed: SuppressedBonus[] = [];

  // Abilities
  for (const id of ABILITY_ORDER) {
    const b = before.abilities[id];
    const a = after.abilities[id];
    const components = componentDelta(b.components, a.components);
    if (b.total !== a.total) {
      lines.push({
        key: `ability:${id}`,
        label: ABILITY_ABBR[id],
        before: String(b.total),
        after: String(a.total),
        detail: b.mod !== a.mod ? `mod ${signed(b.mod)} → ${signed(a.mod)}` : undefined,
        components,
      });
    }
    collectSuppressed(ABILITY_ABBR[id], b.components, a.components, suppressed);
  }

  // Armor Class
  const acDelta = (keep: (c: AcComponent) => boolean) =>
    componentDelta(before.ac.components.filter(keep), after.ac.components.filter(keep));
  pushNumber(
    lines,
    "ac:normal",
    "AC",
    before.ac.normal,
    after.ac.normal,
    undefined,
    acDelta(() => true),
    true,
  );
  pushNumber(
    lines,
    "ac:touch",
    "Touch AC",
    before.ac.touch,
    after.ac.touch,
    undefined,
    acDelta((c) => !TOUCH_EXCLUDED[c.category]),
    true,
  );
  pushNumber(
    lines,
    "ac:flat",
    "Flat-footed AC",
    before.ac.flatFooted,
    after.ac.flatFooted,
    undefined,
    acDelta((c) => !FLAT_FOOTED_EXCLUDED[c.category] || c.value < 0),
    true,
  );
  conditionalLines(
    "ac",
    "AC",
    [before.ac.normal, after.ac.normal],
    before.ac.conditionals,
    after.ac.conditionals,
    lines,
    true,
  );
  conditionalLines(
    "ac:touch",
    "Touch AC",
    [before.ac.touch, after.ac.touch],
    before.ac.touchConditionals,
    after.ac.touchConditionals,
    lines,
    true,
  );
  collectSuppressed("AC", before.ac.components, after.ac.components, suppressed);

  // Saves
  for (const key of SAVE_KEYS) {
    const b = before.saves[key];
    const a = after.saves[key];
    pushNumber(
      lines,
      `save:${key}`,
      SAVE_NAMES[key],
      b.total,
      a.total,
      undefined,
      componentDelta(b.components, a.components),
    );
    conditionalLines(
      `save:${key}`,
      SAVE_NAMES[key],
      [b.total, a.total],
      b.conditionals,
      a.conditionals,
      lines,
    );
    collectSuppressed(SAVE_NAMES[key], b.components, a.components, suppressed);
  }

  // Initiative
  pushNumber(
    lines,
    "initiative",
    "Initiative",
    before.initiative.total,
    after.initiative.total,
    undefined,
    componentDelta(before.initiative.components, after.initiative.components),
  );
  collectSuppressed(
    "Initiative",
    before.initiative.components,
    after.initiative.components,
    suppressed,
  );

  // CMB / CMD (bare totals on the sheet, so no provenance)
  pushNumber(lines, "cmb", "CMB", before.cmb, after.cmb);
  pushNumber(lines, "cmd", "CMD", before.cmd, after.cmd, undefined, undefined, true);
  conditionalLines(
    "cmb",
    "CMB",
    [before.cmb, after.cmb],
    before.cmbConditionals,
    after.cmbConditionals,
    lines,
  );
  conditionalLines(
    "cmd",
    "CMD",
    [before.cmd, after.cmd],
    before.cmdConditionals,
    after.cmdConditionals,
    lines,
    true,
  );

  // Weapon attack lines
  for (const [i, b, a] of matchWeapons(before.attacks, after.attacks)) {
    const attackComponents = componentDelta(b.attack.components, a.attack.components);
    const damageComponents = componentDelta(b.damageBonus.components, a.damageBonus.components);
    const attackChanged = b.attack.total !== a.attack.total;
    const damageChanged = b.damageBonus.total !== a.damageBonus.total;
    if (attackChanged) {
      lines.push({
        key: `weapon:${i}:attack`,
        label: b.name,
        before: signed(b.attack.total),
        after: signed(a.attack.total),
        detail: damageChanged
          ? `dmg ${signed(b.damageBonus.total)} → ${signed(a.damageBonus.total)}`
          : undefined,
        components: mergeComponents(attackComponents, damageChanged ? damageComponents : undefined),
      });
    } else if (damageChanged) {
      lines.push({
        key: `weapon:${i}:damage`,
        label: `${b.name} dmg`,
        before: signed(b.damageBonus.total),
        after: signed(a.damageBonus.total),
        components: damageComponents,
      });
    }
    collectSuppressed(b.name, b.attack.components, a.attack.components, suppressed);
    collectSuppressed(b.name, b.damageBonus.components, a.damageBonus.components, suppressed);
  }

  // Base melee/ranged attack, only when no weapon line carries it
  if (before.attacks.length === 0 && after.attacks.length === 0) {
    pushNumber(
      lines,
      "attack:melee",
      "Melee attack",
      before.attack.melee.total,
      after.attack.melee.total,
      undefined,
      componentDelta(before.attack.melee.components, after.attack.melee.components),
    );
    pushNumber(
      lines,
      "attack:ranged",
      "Ranged attack",
      before.attack.ranged.total,
      after.attack.ranged.total,
      undefined,
      componentDelta(before.attack.ranged.components, after.attack.ranged.components),
    );
    collectSuppressed(
      "Melee attack",
      before.attack.melee.components,
      after.attack.melee.components,
      suppressed,
    );
    collectSuppressed(
      "Ranged attack",
      before.attack.ranged.components,
      after.attack.ranged.components,
      suppressed,
    );
  }

  // Natural attacks
  for (const [i, b, a] of matchByName(before.naturalAttacks ?? [], after.naturalAttacks ?? [])) {
    const attackChanged = b.attackBonus !== a.attackBonus;
    const damageChanged = b.damageBonus !== a.damageBonus;
    if (attackChanged) {
      lines.push({
        key: `natural:${i}:attack`,
        label: b.name,
        before: signed(b.attackBonus),
        after: signed(a.attackBonus),
        detail: damageChanged
          ? `dmg ${signed(b.damageBonus)} → ${signed(a.damageBonus)}`
          : undefined,
        components: mergeComponents(
          componentDelta(b.attackComponents, a.attackComponents),
          damageChanged ? componentDelta(b.damageComponents, a.damageComponents) : undefined,
        ),
      });
    } else if (damageChanged) {
      lines.push({
        key: `natural:${i}:damage`,
        label: `${b.name} dmg`,
        before: signed(b.damageBonus),
        after: signed(a.damageBonus),
        components: componentDelta(b.damageComponents, a.damageComponents),
      });
    }
    collectSuppressed(b.name, b.attackComponents, a.attackComponents, suppressed);
    collectSuppressed(b.name, b.damageComponents, a.damageComponents, suppressed);
  }

  // Kinetic blast lines
  const afterBlasts = new Map(after.kineticBlasts.map((b) => [b.id, b]));
  for (const b of before.kineticBlasts) {
    const a = afterBlasts.get(b.id);
    if (!a) continue;
    const attackChanged = b.attack.total !== a.attack.total;
    const damageChanged = b.damageBonus.total !== a.damageBonus.total;
    if (attackChanged) {
      lines.push({
        key: `blast:${b.id}:attack`,
        label: b.name,
        before: signed(b.attack.total),
        after: signed(a.attack.total),
        detail: damageChanged
          ? `dmg ${signed(b.damageBonus.total)} → ${signed(a.damageBonus.total)}`
          : undefined,
        components: mergeComponents(
          componentDelta(b.attack.components, a.attack.components),
          damageChanged
            ? componentDelta(b.damageBonus.components, a.damageBonus.components)
            : undefined,
        ),
      });
    } else if (damageChanged) {
      lines.push({
        key: `blast:${b.id}:damage`,
        label: `${b.name} dmg`,
        before: signed(b.damageBonus.total),
        after: signed(a.damageBonus.total),
        components: componentDelta(b.damageBonus.components, a.damageBonus.components),
      });
    }
    collectSuppressed(b.name, b.attack.components, a.attack.components, suppressed);
    collectSuppressed(b.name, b.damageBonus.components, a.damageBonus.components, suppressed);
  }

  // HP
  pushNumber(
    lines,
    "hp:max",
    "HP max",
    before.hp.max,
    after.hp.max,
    undefined,
    componentDelta(before.hp.components, after.hp.components),
    true,
  );
  pushNumber(
    lines,
    "hp:temp",
    "Temp HP",
    before.hp.grantedTemp.total,
    after.hp.grantedTemp.total,
    undefined,
    componentDelta(before.hp.grantedTemp.components, after.hp.grantedTemp.components),
    true,
  );
  collectSuppressed("HP max", before.hp.components, after.hp.components, suppressed);

  // Speed
  for (const key of unionKeys(before.speeds, after.speeds)) {
    const b = before.speeds[key];
    const a = after.speeds[key];
    if (b === undefined || a === undefined || b === a) continue;
    lines.push({
      key: `speed:${key}`,
      label: key === "land" ? "Speed" : `${capitalizeFirst(key)} speed`,
      before: `${b} ft`,
      after: `${a} ft`,
    });
  }

  // Skills, alphabetical by display name
  const skillIds = unionKeys(before.skills, after.skills).sort((x, y) =>
    skillName(x).localeCompare(skillName(y)),
  );
  for (const id of skillIds) {
    const b = before.skills[id];
    const a = after.skills[id];
    if (!b || !a) continue;
    pushNumber(
      lines,
      `skill:${id}`,
      skillName(id),
      b.total,
      a.total,
      undefined,
      componentDelta(b.components, a.components),
    );
    collectSuppressed(skillName(id), b.components, a.components, suppressed);
  }

  return { lines, suppressed };
}

const ABILITY_ORDER: AbilityId[] = ["str", "dex", "con", "int", "wis", "cha"];
const SAVE_KEYS = ["fort", "ref", "will"] as const;
/** AC buckets touch AC drops, and the ones flat-footed AC drops. */
const TOUCH_EXCLUDED: Partial<Record<AcComponent["category"], true>> = {
  armor: true,
  shield: true,
  natural: true,
};
const FLAT_FOOTED_EXCLUDED: Partial<Record<AcComponent["category"], true>> = {
  dex: true,
  dodge: true,
};

function pushNumber(
  lines: DeltaLine[],
  key: string,
  label: string,
  before: number,
  after: number,
  detail?: string,
  components?: DeltaComponents,
  unsigned = false,
): void {
  if (before === after) return;
  const format = unsigned ? String : signed;
  lines.push({ key, label, before: format(before), after: format(after), detail, components });
}

/**
 * Situational totals, one line per merged entry whose total moved. The engine
 * omits an entry whose total equals the headline, so a missing side reads as
 * the headline: that is how a feat's first "+2 vs poison" shows up at all.
 * One engine entry can cover several categories ("spells, SLAs, poison");
 * those stay one line so they spend one of the capped slots.
 */
function conditionalLines(
  keyPrefix: string,
  statLabel: string,
  [beforeHeadline, afterHeadline]: [number, number],
  before: ConditionalTotal[] | undefined,
  after: ConditionalTotal[] | undefined,
  lines: DeltaLine[],
  unsigned = false,
): void {
  const format = unsigned ? String : signed;
  const entries = new Map<string, { before: number; after: number; label: string }>();
  const record = (category: string, total: number, label: string, after: boolean) => {
    const row = entries.get(category) ?? { before: beforeHeadline, after: afterHeadline, label };
    if (after) row.after = total;
    else row.before = total;
    entries.set(category, row);
  };
  for (const entry of before ?? []) {
    for (const [i, category] of entry.categories.entries()) {
      record(category, entry.total, entry.labels[i] ?? category, false);
    }
  }
  for (const entry of after ?? []) {
    for (const [i, category] of entry.categories.entries()) {
      record(category, entry.total, entry.labels[i] ?? category, true);
    }
  }
  const groups = new Map<string, { before: number; after: number; labels: Set<string> }>();
  for (const { before: bt, after: at, label } of entries.values()) {
    if (bt === at) continue;
    const key = `${keyPrefix}:conditional:${bt}:${at}`;
    const group = groups.get(key);
    if (group) group.labels.add(label);
    else groups.set(key, { before: bt, after: at, labels: new Set([label]) });
  }
  for (const [key, { before: bt, after: at, labels }] of groups) {
    lines.push({
      key,
      label: `${statLabel} vs ${[...labels].join(", ")}`,
      before: format(bt),
      after: format(at),
    });
  }
}

/**
 * Pair attacks by name (with the index as a tiebreak for duplicate names),
 * never by array position alone: the candidates that reach this module do not
 * reorder weapons, but a future one may.
 */
function matchWeapons(
  before: DerivedSheet["attacks"],
  after: DerivedSheet["attacks"],
): Array<[number, DerivedSheet["attacks"][number], DerivedSheet["attacks"][number]]> {
  const pairs: Array<[number, DerivedSheet["attacks"][number], DerivedSheet["attacks"][number]]> =
    [];
  const used = new Set<number>();
  before.forEach((b, i) => {
    let at = after.findIndex(
      (a, j) => !used.has(j) && a.name === b.name && a.category === b.category,
    );
    if (at === -1) {
      const candidate = after[i];
      if (candidate && !used.has(i) && candidate.name === b.name) at = i;
    }
    if (at === -1) return;
    used.add(at);
    pairs.push([i, b, after[at]!]);
  });
  return pairs;
}

/** Pair natural attacks by name, falling back to position for duplicate names. */
function matchByName<T extends { name: string }>(before: T[], after: T[]): Array<[number, T, T]> {
  const pairs: Array<[number, T, T]> = [];
  const used = new Set<number>();
  before.forEach((b, i) => {
    let at = after.findIndex((a, j) => !used.has(j) && a.name === b.name);
    if (at === -1 && after[i] && !used.has(i) && after[i]!.name === b.name) at = i;
    if (at === -1) return;
    used.add(at);
    pairs.push([i, b, after[at]!]);
  });
  return pairs;
}

function unionKeys<T>(a: Record<string, T>, b: Record<string, T>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])];
}

function componentKey(c: ModifierComponent): string {
  return `${c.source}\u0000${c.type}\u0000${c.value}\u0000${c.applied ? 1 : 0}`;
}

/** Entries of `xs` not accounted for by an equal entry in `ys`. */
function unmatched(
  xs: readonly ModifierComponent[],
  ys: readonly ModifierComponent[],
): ModifierComponent[] {
  const counts = new Map<string, number>();
  for (const y of ys) {
    const key = componentKey(y);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out: ModifierComponent[] = [];
  for (const x of xs) {
    const key = componentKey(x);
    const n = counts.get(key) ?? 0;
    if (n > 0) counts.set(key, n - 1);
    else out.push(x);
  }
  return out;
}

function componentDelta(
  before: readonly ModifierComponent[] | undefined,
  after: readonly ModifierComponent[] | undefined,
): DeltaComponents | undefined {
  const added = unmatched(after ?? [], before ?? []);
  const removed = unmatched(before ?? [], after ?? []);
  return added.length > 0 || removed.length > 0 ? { added, removed } : undefined;
}

function mergeComponents(
  first: DeltaComponents | undefined,
  second: DeltaComponents | undefined,
): DeltaComponents | undefined {
  if (!first) return second;
  if (!second) return first;
  return {
    added: [...first.added, ...second.added],
    removed: [...first.removed, ...second.removed],
  };
}

/**
 * A candidate bonus that landed on the sheet but lost its stacking contest:
 * find the applied same-type source that beat it. Bonuses the engine cannot
 * attribute still get a generic sentence (see {@link suppressionSentence}).
 */
function collectSuppressed(
  stat: string,
  before: readonly ModifierComponent[],
  after: readonly ModifierComponent[],
  out: SuppressedBonus[],
): void {
  // A component that was applied before and is struck after is an existing
  // bonus the candidate BEAT, not a candidate bonus that lost. Its strike is
  // already visible in the line's provenance; only genuinely new struck
  // components get the "no change" sentence.
  const beaten = new Set(
    unmatched(before, after).map((x) => `${x.source}\u0000${x.type}\u0000${x.value}`),
  );
  for (const c of unmatched(after, before)) {
    if (c.applied || c.value <= 0) continue;
    if (beaten.has(`${c.source}\u0000${c.type}\u0000${c.value}`)) continue;
    const by = after
      .filter(
        (x) =>
          x.applied &&
          x !== c &&
          x.type.toLowerCase() === c.type.toLowerCase() &&
          x.value >= c.value,
      )
      .sort((x, y) => y.value - x.value)[0];
    out.push({
      stat,
      source: c.source,
      type: c.type,
      value: c.value,
      by: by ? { source: by.source, value: by.value } : undefined,
    });
  }
}

function typeLabel(type: string): string {
  return type === "enh" ? "enhancement" : type;
}

/** The same loss, scoped to its stat, when other lines in the block did change. */
function suppressionNote(s: SuppressedBonus): string {
  const bonus = `${signed(s.value)} ${typeLabel(s.type)}`;
  if (s.by) return `${s.stat}: ${bonus} beaten by ${s.by.source} (${signed(s.by.value)})`;
  return `${s.stat}: ${bonus} already covered by a higher bonus`;
}

/** One sentence for the no-change panel, e.g. "No change: +2 enhancement to STR beaten by Bull's Strength (+4)". */
export function suppressionSentence(s: SuppressedBonus): string {
  const bonus = `${signed(s.value)} ${typeLabel(s.type)}`;
  const stat = s.stat ? ` to ${s.stat}` : "";
  if (s.by) {
    return `No change: ${bonus}${stat} beaten by ${s.by.source} (${signed(s.by.value)})`;
  }
  return `No change: ${bonus}${stat} already covered by a higher bonus`;
}

function diffPools(
  before: readonly DerivedResourcePool[],
  after: readonly DerivedResourcePool[],
): DeltaLine[] {
  const lines: DeltaLine[] = [];
  const beforeById = new Map(before.map((p) => [p.id, p]));
  const afterIds = new Set(after.map((p) => p.id));
  for (const p of after) {
    const b = beforeById.get(p.id);
    if (!b) {
      lines.push({ key: `pool:${p.id}`, label: p.name, before: "0", after: String(p.max) });
    } else if (b.max !== p.max) {
      lines.push({
        key: `pool:${p.id}`,
        label: p.name,
        before: String(b.max),
        after: String(p.max),
      });
    }
  }
  for (const b of before) {
    if (!afterIds.has(b.id)) {
      lines.push({ key: `pool:${b.id}`, label: b.name, before: String(b.max), after: "0" });
    }
  }
  return lines;
}
