/**
 * Encounter tracking for a statblock page: hit points and conditions for the
 * one creature this browser tab has open. Pure logic only; the panel UI and
 * the sessionStorage hook live elsewhere.
 *
 * State stores damage *taken*, not current hp: toggling a template mid-fight
 * moves the maximum, and damage already dealt should ride along rather than
 * being rescaled or lost.
 */

import type { Monster } from "@pf1/schema";

export interface TrackState {
  /** Damage taken so far; >= 0 and may exceed the printed hp (negative current hp). */
  damage: number;
  /** Active condition ids, in the order they were marked. */
  conditions: string[];
  /**
   * Adjustment keys the bestiary page had applied, persisted with the rest so
   * a reload restores the whole worksheet. The summon page keeps its own
   * template selection in the URL and leaves this empty.
   */
  adjustments: string[];
}

export const EMPTY_TRACK: TrackState = { damage: 0, conditions: [], adjustments: [] };

/**
 * Several copies of one creature on one page (three celestial eagles from a
 * single casting) each get their own record. Copy 0 keeps the original
 * `track:<id>` key so a record written before copies existed still loads as
 * the first copy; later copies hang off it as `#2`, `#3`, ... and the count
 * lives beside them.
 */
export function trackStorageKey(monsterId: string, copy: number): string {
  return copy === 0 ? `track:${monsterId}` : `track:${monsterId}#${copy + 1}`;
}

export function copiesStorageKey(monsterId: string): string {
  return `track:${monsterId}:copies`;
}

/** The copy the worksheet last showed; session-scoped like the records themselves. */
export function activeCopyStorageKey(monsterId: string): string {
  return `track:${monsterId}:active`;
}

/** Clamp a stored active-copy index to the records that exist. */
export function decodeActiveCopy(raw: string | null, copies: number): number {
  const n = Number(raw);
  if (raw === null || !Number.isInteger(n) || n < 0) return 0;
  return Math.min(n, copies - 1);
}

export interface StoredWorksheet {
  /** Copy 0's record; templates and feats apply to every copy on the page. */
  adjustments: string[];
  /** The active copy's conditions, the ones the reader has marked. */
  conditions: string[];
}

/**
 * The worksheet the bestiary page last showed, for the printed card. It reads
 * the same records `useTrackGroup` does: adjustments from copy 0, conditions
 * from the copy the reader had active. `storage` is a getter because touching
 * `sessionStorage` itself throws when the browser blocks storage.
 */
export function readStoredWorksheet(
  storage: () => Pick<Storage, "getItem">,
  monsterId: string,
): StoredWorksheet {
  try {
    const store = storage();
    const copies = clampCopies(Number(store.getItem(copiesStorageKey(monsterId)) ?? 1));
    const active = decodeActiveCopy(store.getItem(activeCopyStorageKey(monsterId)), copies);
    return {
      adjustments: decodeTrackState(store.getItem(trackStorageKey(monsterId, 0))).adjustments,
      conditions: decodeTrackState(store.getItem(trackStorageKey(monsterId, active))).conditions,
    };
  } catch {
    return { adjustments: [], conditions: [] };
  }
}

/** Hard ceiling on copies per page: a summon yields at most 1d4+1 (+1 Superior Summoning) of a kind. */
export const MAX_COPIES = 12;

export function clampCopies(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(MAX_COPIES, Math.trunc(n)));
}

export function isTrackEmpty(state: TrackState): boolean {
  return state.damage === 0 && state.conditions.length === 0 && state.adjustments.length === 0;
}

/** Keeps the arithmetic printable; no monster survives anywhere near this. */
export const DAMAGE_CAP = 99_999;

export function clampDamage(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(DAMAGE_CAP, Math.trunc(n)));
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** Tolerant decoder for a stored record: anything malformed collapses to empty. */
export function decodeTrackState(raw: string | null): TrackState {
  if (!raw) return EMPTY_TRACK;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY_TRACK;
    const rec = parsed as Record<string, unknown>;
    return {
      damage: clampDamage(typeof rec.damage === "number" ? rec.damage : 0),
      conditions: strings(rec.conditions),
      adjustments: strings(rec.adjustments),
    };
  } catch {
    return EMPTY_TRACK;
  }
}

export function encodeTrackState(state: TrackState): string {
  return JSON.stringify(state);
}

export type HpStatusKind = "up" | "disabled" | "dying" | "dead" | "destroyed";

export interface HpStatusResult {
  kind: HpStatusKind;
  /** One-line rules reminder for the page; null while the creature is above 0. */
  text: string | null;
  /** Condition entry to link the reminder to, when one exists in the reference data. */
  conditionId?: string;
  /**
   * Set when the hp line carries regeneration: such a creature cannot die
   * while its regeneration functions, so a "dying"/"dead" reading needs this
   * caveat next to it.
   */
  regenerationCaveat?: string;
}

const REGENERATION_CAVEAT =
  "It has regeneration (see the hp line): it cannot die while its regeneration " +
  "functions, only fall unconscious.";

/**
 * The CRB "Injury and Death" ladder read against the printed statblock:
 * disabled at exactly 0, dying below 0, dead at negative hp equal to Con.
 * Undead and constructs are destroyed at 0 by their creature-type traits, as
 * is anything with no Con score at all (the nonability rule).
 */
export function hpStatus(monster: Monster, current: number): HpStatusResult {
  if (current > 0) return { kind: "up", text: null };

  const type = monster.creatureType;
  const con = monster.abilityScores?.con;
  if (type === "undead" || type === "construct" || con === undefined) {
    return {
      kind: "destroyed",
      text: "Destroyed: undead, constructs, and creatures without a Constitution score are removed from play at 0 hit points.",
    };
  }

  if (current === 0) {
    return {
      kind: "disabled",
      conditionId: "disabled",
      text: "Disabled: one move or standard action a round, and a strenuous action deals 1 damage.",
    };
  }

  const regenerating = monster.hpNote?.toLowerCase().includes("regeneration") ?? false;
  const deadAt = -con;
  if (current <= deadAt) {
    return {
      kind: "dead",
      text: `Dead: hit points at or below ${deadAt} (its Constitution score in the negatives).`,
      ...(regenerating ? { regenerationCaveat: REGENERATION_CAVEAT } : {}),
    };
  }
  return {
    kind: "dying",
    conditionId: "unconscious",
    text: `Dying: unconscious, loses 1 hp each round until stabilized. Dead at ${deadAt} hp.`,
    ...(regenerating ? { regenerationCaveat: REGENERATION_CAVEAT } : {}),
  };
}

/**
 * A summon's countdown: rounds spent against a duration of 1 round per caster
 * level. One casting has one countdown however many copies it yielded. It is
 * stored apart from the copies' hp and conditions, and `elapsed` is the stored
 * truth: the rounds left are recomputed from the current caster level, so
 * correcting CL mid-fight keeps the rounds already spent.
 */
export interface Casting {
  /** Rounds advanced so far; never negative. May exceed the duration after CL is lowered. */
  elapsed: number;
  /** Typed-in duration, used only while no caster level is set. */
  manualDuration?: number;
  /** The caster level when the first round was advanced, to say when it has since changed. */
  castCl?: number;
}

export const NO_CASTING: Casting = { elapsed: 0 };

export const MAX_CAST_DURATION = 99;
const MAX_CAST_ELAPSED = 999;
const MAX_CASTER_LEVEL = 40;

export function castingStorageKey(monsterId: string): string {
  return `track:${monsterId}:casting`;
}

const boundedInt = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;

/** Nothing worth storing: the removal case for a record that has been fully undone. */
export function isCastingEmpty(c: Casting): boolean {
  return c.elapsed === 0 && c.manualDuration === undefined;
}

/** Tolerant decoder: any malformed field is dropped on its own, anything unreadable is a fresh casting. */
export function decodeCasting(raw: string | null): Casting {
  if (!raw) return NO_CASTING;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return NO_CASTING;
    const rec = parsed as Record<string, unknown>;
    const elapsed = boundedInt(rec.elapsed, 0, MAX_CAST_ELAPSED) ?? 0;
    const manualDuration = boundedInt(rec.manualDuration, 1, MAX_CAST_DURATION);
    const castCl = boundedInt(rec.castCl, 1, MAX_CASTER_LEVEL);
    return {
      elapsed,
      ...(manualDuration !== undefined && { manualDuration }),
      ...(castCl !== undefined && elapsed > 0 && { castCl }),
    };
  } catch {
    return NO_CASTING;
  }
}

export function encodeCasting(c: Casting): string {
  return JSON.stringify(c);
}

/** Total rounds: the caster level when known, else the typed-in figure; null means unknown, never a guess. */
export function castingDuration(c: Casting, cl: number | undefined): number | null {
  return cl ?? c.manualDuration ?? null;
}

export type CastingPhase = "unknown" | "running" | "last" | "expired";

export interface CastingView {
  /** Total rounds, or null while neither a caster level nor a manual figure is set. */
  duration: number | null;
  /** Rounds passed, as stored (may exceed `duration` after CL is lowered). */
  elapsed: number;
  /** Rounds remaining, clamped at zero; null when `duration` is. */
  left: number | null;
  phase: CastingPhase;
  /** Set when the caster level now differs from the one the countdown began under. */
  clChange: { from: number; to: number } | null;
}

export function castingView(c: Casting, cl: number | undefined): CastingView {
  const duration = castingDuration(c, cl);
  const left = duration === null ? null : Math.max(0, duration - c.elapsed);
  const phase: CastingPhase =
    left === null ? "unknown" : left === 0 ? "expired" : left === 1 ? "last" : "running";
  const clChange =
    cl !== undefined && c.castCl !== undefined && c.castCl !== cl
      ? { from: c.castCl, to: cl }
      : null;
  return { duration, elapsed: c.elapsed, left, phase, clChange };
}

/** One round passes. Does nothing while the duration is unknown or already spent: the count clamps at zero. */
export function advanceRound(c: Casting, cl: number | undefined): Casting {
  const view = castingView(c, cl);
  if (view.left === null || view.left === 0) return c;
  return { ...c, elapsed: c.elapsed + 1, castCl: c.castCl ?? cl };
}

/**
 * Undoes one advance. From an overrun (CL lowered below the rounds already
 * spent) it lands on the last round rather than another expired reading.
 */
export function stepBackRound(c: Casting, cl: number | undefined): Casting {
  if (c.elapsed === 0) return c;
  const duration = castingDuration(c, cl);
  const spent = duration === null ? c.elapsed : Math.min(c.elapsed, duration);
  const elapsed = Math.max(0, spent - 1);
  return elapsed === 0 ? { ...c, elapsed, castCl: undefined } : { ...c, elapsed };
}

/** Typed-in duration for a casting with no caster level; anything out of range or blank clears it. */
export function setManualDuration(c: Casting, rounds: number | undefined): Casting {
  return { ...c, manualDuration: boundedInt(rounds, 1, MAX_CAST_DURATION) };
}

/** A fresh casting: all rounds back, and no remembered manual duration (a new cast needs its own figure when CL is unknown). */
export function startNewCasting(): Casting {
  return NO_CASTING;
}
