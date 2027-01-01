/**
 * Damage that repeats every round: bleed, burning, acid. Pure transitions over
 * `live.ongoingDamage`, and the round clock that deals it.
 *
 * Flat amounts land by themselves when the round advances. Dice don't, because
 * this app never rolls: the entry counts a roll owed (`due`) and waits for the
 * player to enter it ({@link settleRoll}).
 *
 * PF1 bleed rules (CRB, Conditions): it ignores damage reduction; bleeds
 * dealing the same kind of damage don't stack, the worst one applies, and
 * ability drain is worse than ability damage; a DC 15 Heal check or any magic
 * that heals hit point damage ends it. Whether healing was magical is the
 * table's knowledge, so healing never ends a bleed on its own here.
 */
import { compute, resolveDamage, type DamageTypeId } from "@pf1/engine";
import type { CharacterDoc, Defenses, DerivedSheet, OngoingDamage, RefData } from "@pf1/schema";

import { consumePools, livePools } from "./ablative.js";
import { getAbilityAffliction, setAbilityAffliction } from "./afflictions.js";
import { advanceRound } from "./buffs.js";
import { applyDamage } from "./hp.js";
import { localId } from "./ids.js";
import { ABILITY_NAMES } from "./names.js";
import type { OngoingDamageInput } from "./ongoingInput.js";

/** What the damage is, without its amount: "bleed", "Constitution bleed", "fire". */
function ongoingNoun(entry: OngoingDamageInput): string {
  if (!entry.bleed) return entry.type && entry.type !== "unspecified" ? entry.type : "damage";
  return [entry.ability && ABILITY_NAMES[entry.ability], entry.drain && "drain", "bleed"]
    .filter(Boolean)
    .join(" ");
}

/** e.g. "5 bleed", "1d6 fire". */
export function ongoingLabel(entry: OngoingDamageInput): string {
  return `${entry.perRound} ${ongoingNoun(entry)}`;
}

export function ongoingOf(doc: CharacterDoc): readonly OngoingDamage[] {
  return doc.live.ongoingDamage ?? [];
}

export function isBleeding(doc: CharacterDoc): boolean {
  return ongoingOf(doc).some((entry) => entry.bleed);
}

function withOngoing(doc: CharacterDoc, list: OngoingDamage[]): CharacterDoc {
  return { ...doc, live: { ...doc.live, ongoingDamage: list.length > 0 ? list : undefined } };
}

/** Mean of one round's damage, to rank a dice bleed against a flat one. */
function averagePerRound(perRound: number | string): number {
  if (typeof perRound === "number") return perRound;
  const [, count, sides, bonus] = /^(\d+)d(\d+)([+-]\d+)?$/.exec(perRound) ?? [];
  return (Number(count ?? 0) * (Number(sides ?? 0) + 1)) / 2 + Number(bonus ?? 0);
}

/** Positive when `a` is the worse bleed. Only meaningful for the same kind of damage. */
function compareBleeds(a: OngoingDamageInput, b: OngoingDamageInput): number {
  return (
    Number(a.drain ?? false) - Number(b.drain ?? false) ||
    averagePerRound(a.perRound) - averagePerRound(b.perRound)
  );
}

function sameBleed(a: OngoingDamageInput, b: OngoingDamageInput): boolean {
  return !!a.bleed && !!b.bleed && a.ability === b.ability;
}

/** True when `a` is at least as bad as `b` for at least as long, so `b` can never matter. */
function outlasts(a: OngoingDamageInput, b: OngoingDamageInput): boolean {
  if (!sameBleed(a, b) || compareBleeds(a, b) < 0) return false;
  return (
    a.remainingRounds === undefined ||
    (b.remainingRounds !== undefined && a.remainingRounds >= b.remainingRounds)
  );
}

/**
 * Start an ongoing effect. A bleed already covered by a worse one returns
 * `doc` unchanged, and a new bleed replaces the ones it covers, so being
 * re-cut every round doesn't pile up entries. An entry still owed a roll is
 * kept: that damage was already due.
 */
export function addOngoing(doc: CharacterDoc, input: OngoingDamageInput): CharacterDoc {
  const list = ongoingOf(doc);
  if (list.some((entry) => outlasts(entry, input))) return doc;
  return withOngoing(doc, [
    ...list.flatMap((entry) => {
      if (!outlasts(input, entry)) return [entry];
      return entry.due ? [{ ...entry, remainingRounds: 0 }] : [];
    }),
    { ...input, id: localId("ongoing-") },
  ]);
}

export function removeOngoing(doc: CharacterDoc, id: string): CharacterDoc {
  return withOngoing(
    doc,
    ongoingOf(doc).filter((entry) => entry.id !== id),
  );
}

/** End every bleed, hit point and ability alike: one cure stops them all. */
export function stopBleeding(doc: CharacterDoc): CharacterDoc {
  if (!isBleeding(doc)) return doc;
  return withOngoing(
    doc,
    ongoingOf(doc).filter((entry) => !entry.bleed),
  );
}

/** Set the rounds left, or clear the limit with `undefined` or anything below 1. */
export function setOngoingRounds(
  doc: CharacterDoc,
  id: string,
  rounds: number | undefined,
): CharacterDoc {
  const remainingRounds = rounds !== undefined && rounds >= 1 ? Math.trunc(rounds) : undefined;
  return withOngoing(
    doc,
    ongoingOf(doc).map((entry) => (entry.id === id ? { ...entry, remainingRounds } : entry)),
  );
}

/** Why `entry` can't hurt this character, or `undefined` when it can. */
export function ongoingImmunity(
  entry: OngoingDamageInput,
  defenses: Defenses | undefined,
): string | undefined {
  if (!entry.bleed) {
    const immune = defenses?.immunities?.some((e) => e.qualifier === entry.type);
    return immune ? `Immune to ${entry.type}` : undefined;
  }
  const has = (slug: string) => defenses?.effectImmunities?.some((e) => e.qualifier === slug);
  if (has("bleed")) return "Immune to bleed";
  if (!entry.ability) return undefined;
  if (entry.drain) return has("abilityDrain") ? "Immune to ability drain" : undefined;
  if (has("abilityDamage")) return "Immune to ability damage";
  return entry.ability === "wis" && has("wisdomDamage") ? "Immune to Wisdom damage" : undefined;
}

export interface OngoingView {
  entry: OngoingDamage;
  /** Set when an immunity keeps it from dealing damage. */
  immunity?: string;
  /** Set when a worse bleed of the same kind applies instead. */
  coveredBy?: OngoingDamage;
}

/** Every ongoing effect, with the reason any of them isn't dealing damage. */
export function ongoingViews(doc: CharacterDoc, defenses: Defenses | undefined): OngoingView[] {
  const views = ongoingOf(doc).map((entry): OngoingView => ({
    entry,
    immunity: ongoingImmunity(entry, defenses),
  }));
  const live = views.filter((v) => v.immunity === undefined && v.entry.remainingRounds !== 0);
  return views.map((view) => {
    if (!live.includes(view)) return view;
    const worst = live
      .filter((other) => sameBleed(view.entry, other.entry))
      .reduce((a, b) => (compareBleeds(b.entry, a.entry) > 0 ? b : a), view);
    // Ties go to the first listed, so two equal bleeds never cover each other.
    const lead = live.find(
      (other) =>
        sameBleed(view.entry, other.entry) && compareBleeds(other.entry, worst.entry) === 0,
    );
    return lead && lead !== view ? { ...view, coveredBy: lead.entry } : view;
  });
}

/** Damage one effect dealt, after defenses. */
interface OngoingHit {
  noun: string;
  amount: number;
}

function deal(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  entry: OngoingDamage,
  amount: number,
): { doc: CharacterDoc; hit: OngoingHit } {
  const noun = ongoingNoun(entry);
  if (entry.bleed && entry.ability) {
    const kind = entry.drain ? "drain" : "damage";
    const points = getAbilityAffliction(doc, kind, entry.ability) + amount;
    return {
      doc: setAbilityAffliction(doc, kind, entry.ability, points),
      hit: { noun, amount },
    };
  }
  if (entry.bleed) return { doc: applyDamage(doc, amount), hit: { noun, amount } };
  const resolution = resolveDamage(
    [{ amount, type: (entry.type ?? "unspecified") as DamageTypeId }],
    sheet.defenses,
    { pools: livePools(doc, sheet.level) },
  );
  return {
    doc: applyDamage(consumePools(doc, resolution.pools), resolution.final),
    hit: { noun, amount: resolution.final },
  };
}

function dealRound(
  doc: CharacterDoc,
  startSheet: DerivedSheet,
  refData: RefData,
): { doc: CharacterDoc; hits: OngoingHit[] } {
  const hits: OngoingHit[] = [];
  const list: OngoingDamage[] = [];
  let next = doc;
  let sheet = startSheet;
  for (const { entry, immunity, coveredBy } of ongoingViews(doc, startSheet.defenses)) {
    if (entry.remainingRounds === 0) {
      list.push(entry);
      continue;
    }
    let ticked = entry;
    if (immunity === undefined && !coveredBy) {
      if (typeof entry.perRound === "number") {
        const dealt = deal(next, sheet, entry, entry.perRound);
        // A spent stoneskin is gone: its DR can't meet the next source.
        if (dealt.doc.live.activeBuffs.length !== next.live.activeBuffs.length) {
          sheet = compute(dealt.doc, refData);
        }
        next = dealt.doc;
        hits.push(dealt.hit);
      } else {
        ticked = { ...entry, due: (entry.due ?? 0) + 1 };
      }
    }
    if (ticked.remainingRounds !== undefined) {
      ticked = { ...ticked, remainingRounds: ticked.remainingRounds - 1 };
    }
    if (ticked.remainingRounds !== 0 || ticked.due) list.push(ticked);
  }
  return { doc: withOngoing(next, list), hits };
}

export interface ClockResult {
  doc: CharacterDoc;
  /** Damage dealt by the clock, summed per kind. */
  hits: OngoingHit[];
}

/**
 * Advance the round clock and deal the ongoing damage each new round brings.
 * Advancing five rounds is the same as advancing one round five times, so an
 * effect or a resistance running out partway counts for the rounds it lasted.
 */
export function advanceClock(doc: CharacterDoc, refData: RefData, rounds = 1): ClockResult {
  const totals = new Map<string, number>();
  let next = doc;
  let sheetDoc = doc;
  let sheet: DerivedSheet | undefined;
  for (let left = Math.max(0, Math.trunc(rounds)); left > 0; left--) {
    if (ongoingOf(next).length === 0) {
      next = advanceRound(next, left).doc;
      break;
    }
    next = advanceRound(next).doc;
    // Defenses only move when a buff or condition comes or goes.
    if (
      !sheet ||
      next.live.activeBuffs.length !== sheetDoc.live.activeBuffs.length ||
      next.live.conditions !== sheetDoc.live.conditions
    ) {
      sheet = compute(next, refData);
      sheetDoc = next;
    }
    const dealt = dealRound(next, sheet, refData);
    next = dealt.doc;
    for (const { noun, amount } of dealt.hits) {
      totals.set(noun, (totals.get(noun) ?? 0) + amount);
    }
  }
  return { doc: next, hits: [...totals].map(([noun, amount]) => ({ noun, amount })) };
}

/**
 * Apply one owed roll, entered by the player, and take it off the count. It
 * meets the defenses up now, not the ones up in the round it was owed for.
 */
export function settleRoll(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  id: string,
  amount: number,
): CharacterDoc {
  const entry = ongoingOf(doc).find((e) => e.id === id);
  if (!entry?.due) return doc;
  const dealt = deal(doc, sheet, entry, Math.max(0, Math.trunc(amount))).doc;
  const due = entry.due - 1;
  return withOngoing(
    dealt,
    ongoingOf(dealt).flatMap((e) => {
      if (e.id !== id) return [e];
      if (due === 0 && e.remainingRounds === 0) return [];
      return [{ ...e, due: due > 0 ? due : undefined }];
    }),
  );
}

/** Labels of the effects waiting on a roll, e.g. "1d6 fire". */
function rollsOwed(doc: CharacterDoc): string[] {
  return ongoingOf(doc)
    .filter((entry) => entry.due)
    .map(ongoingLabel);
}

/** What a player is told after the clock moved, or `undefined` when ongoing damage did nothing. */
export function clockMessage(
  before: CharacterDoc,
  { doc, hits }: ClockResult,
): { text: string; owed: boolean } | undefined {
  const landed = hits.filter((hit) => hit.amount > 0);
  const owed = rollsOwed(doc);
  const parts: string[] = [];
  if (landed.length > 0) {
    parts.push(`Took ${landed.map((hit) => `${hit.amount} ${hit.noun}`).join(" and ")}`);
  }
  if (before.live.hp.current !== doc.live.hp.current) {
    parts.push(`HP ${before.live.hp.current}→${doc.live.hp.current}`);
  }
  if (owed.length > 0) parts.push(`Roll ${owed.join(" and ")}`);
  return parts.length > 0 ? { text: parts.join(" · "), owed: owed.length > 0 } : undefined;
}
