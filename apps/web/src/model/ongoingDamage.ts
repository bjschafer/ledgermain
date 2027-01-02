/**
 * Damage that repeats every round: bleed, burning, acid. Pure transitions over
 * `ongoingDamage`, and the round clock that deals it. The character and each
 * tracked creature carry their own list; an {@link OngoingTarget} says whose.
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
import type {
  AbilityId,
  CharacterDoc,
  Defenses,
  DerivedSheet,
  OngoingDamage,
  RefData,
} from "@pf1/schema";

import { consumePools, livePools } from "./ablative.js";
import {
  activeCreatureAfflictions,
  getAbilityAffliction,
  setAbilityAffliction,
  setCreatureAbilityAffliction,
} from "./afflictions.js";
import { advanceRound } from "./buffs.js";
import { CREATURE_KEYS, creatureName, type CreatureBuildKey } from "./creatureChanges.js";
import { creatureDefenses } from "./creatureDefenses.js";
import { applyDamage } from "./hp.js";
import { localId } from "./ids.js";
import { ABILITY_NAMES } from "./names.js";
import type { OngoingDamageInput } from "./ongoingInput.js";

/** Who is taking the damage: the character, or one of the tracked creatures. */
export type OngoingTarget = "self" | CreatureBuildKey;

const ONGOING_TARGETS: readonly OngoingTarget[] = ["self", ...CREATURE_KEYS];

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

export function ongoingOf(
  doc: CharacterDoc,
  target: OngoingTarget = "self",
): readonly OngoingDamage[] {
  return (target === "self" ? doc.live : doc.live[target])?.ongoingDamage ?? [];
}

export function isBleeding(doc: CharacterDoc, target: OngoingTarget = "self"): boolean {
  return ongoingOf(doc, target).some((entry) => entry.bleed);
}

/** Everyone who still has an effect running or a roll owed. */
function sufferers(doc: CharacterDoc): OngoingTarget[] {
  return ONGOING_TARGETS.filter((target) => ongoingOf(doc, target).length > 0);
}

/** Whether anyone at all, character or creature, is taking ongoing damage. */
export function anyOngoing(doc: CharacterDoc): boolean {
  return sufferers(doc).length > 0;
}

function withOngoing(
  doc: CharacterDoc,
  target: OngoingTarget,
  list: OngoingDamage[],
): CharacterDoc {
  const ongoingDamage = list.length > 0 ? list : undefined;
  return target === "self"
    ? { ...doc, live: { ...doc.live, ongoingDamage } }
    : { ...doc, live: { ...doc.live, [target]: { ...doc.live[target], ongoingDamage } } };
}

/** End everything on everyone, for a night's rest. */
export function endAllOngoing(doc: CharacterDoc): CharacterDoc {
  return sufferers(doc).reduce((next, target) => withOngoing(next, target, []), doc);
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
export function addOngoing(
  doc: CharacterDoc,
  input: OngoingDamageInput,
  target: OngoingTarget = "self",
): CharacterDoc {
  const list = ongoingOf(doc, target);
  if (list.some((entry) => outlasts(entry, input))) return doc;
  return withOngoing(doc, target, [
    ...list.flatMap((entry) => {
      if (!outlasts(input, entry)) return [entry];
      return entry.due ? [{ ...entry, remainingRounds: 0 }] : [];
    }),
    { ...input, id: localId("ongoing-") },
  ]);
}

export function removeOngoing(
  doc: CharacterDoc,
  id: string,
  target: OngoingTarget = "self",
): CharacterDoc {
  return withOngoing(
    doc,
    target,
    ongoingOf(doc, target).filter((entry) => entry.id !== id),
  );
}

/** End every bleed, hit point and ability alike: one cure stops them all. */
export function stopBleeding(doc: CharacterDoc, target: OngoingTarget = "self"): CharacterDoc {
  if (!isBleeding(doc, target)) return doc;
  return withOngoing(
    doc,
    target,
    ongoingOf(doc, target).filter((entry) => !entry.bleed),
  );
}

/** Set the rounds left, or clear the limit with `undefined` or anything below 1. */
export function setOngoingRounds(
  doc: CharacterDoc,
  id: string,
  rounds: number | undefined,
  target: OngoingTarget = "self",
): CharacterDoc {
  const remainingRounds = rounds !== undefined && rounds >= 1 ? Math.trunc(rounds) : undefined;
  return withOngoing(
    doc,
    target,
    ongoingOf(doc, target).map((entry) =>
      entry.id === id ? { ...entry, remainingRounds } : entry,
    ),
  );
}

/** Why `entry` can't hurt whoever has these defenses, or `undefined` when it can. */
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
export function ongoingViews(
  doc: CharacterDoc,
  defenses: Defenses | undefined,
  target: OngoingTarget = "self",
): OngoingView[] {
  const views = ongoingOf(doc, target).map((entry): OngoingView => ({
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
  target: OngoingTarget;
  noun: string;
  amount: number;
}

/** Defenses of `target`. `sheet` is always the character's own. */
export function defensesOf(
  doc: CharacterDoc,
  refData: RefData,
  sheet: DerivedSheet,
  target: OngoingTarget,
): Defenses | undefined {
  return target === "self" ? sheet.defenses : creatureDefenses(doc, refData, sheet, target);
}

function addAbilityPoints(
  doc: CharacterDoc,
  target: OngoingTarget,
  entry: OngoingDamage & { ability: AbilityId },
  amount: number,
): CharacterDoc {
  const { ability } = entry;
  const kind = entry.drain ? "drain" : "damage";
  if (target === "self") {
    return setAbilityAffliction(
      doc,
      kind,
      ability,
      getAbilityAffliction(doc, kind, ability) + amount,
    );
  }
  const already = activeCreatureAfflictions(doc, target).find(
    (a) => a.ability === ability && a.kind === kind,
  );
  return setCreatureAbilityAffliction(doc, target, kind, ability, (already?.points ?? 0) + amount);
}

/** Creatures store damage taken, not current hit points, and have no temporary ones. */
function loseHp(doc: CharacterDoc, target: OngoingTarget, amount: number): CharacterDoc {
  if (target === "self" || amount === 0) return applyDamage(doc, amount);
  const live = doc.live[target];
  return {
    ...doc,
    live: { ...doc.live, [target]: { ...live, damage: (live?.damage ?? 0) + amount } },
  };
}

function deal(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  target: OngoingTarget,
  defenses: Defenses | undefined,
  entry: OngoingDamage,
  amount: number,
): { doc: CharacterDoc; hit: OngoingHit } {
  const noun = ongoingNoun(entry);
  if (entry.bleed) {
    const { ability } = entry;
    return {
      doc: ability
        ? addAbilityPoints(doc, target, { ...entry, ability }, amount)
        : loseHp(doc, target, amount),
      hit: { target, noun, amount },
    };
  }
  const resolution = resolveDamage(
    [{ amount, type: (entry.type ?? "unspecified") as DamageTypeId }],
    defenses,
    { pools: target === "self" ? livePools(doc, sheet.level) : [] },
  );
  return {
    doc: loseHp(consumePools(doc, resolution.pools), target, resolution.final),
    hit: { target, noun, amount: resolution.final },
  };
}

function dealRound(
  doc: CharacterDoc,
  startSheet: DerivedSheet,
  refData: RefData,
  target: OngoingTarget,
): { doc: CharacterDoc; hits: OngoingHit[] } {
  const hits: OngoingHit[] = [];
  const list: OngoingDamage[] = [];
  let next = doc;
  let sheet = startSheet;
  let defenses = defensesOf(doc, refData, sheet, target);
  for (const { entry, immunity, coveredBy } of ongoingViews(doc, defenses, target)) {
    if (entry.remainingRounds === 0) {
      list.push(entry);
      continue;
    }
    let ticked = entry;
    if (immunity === undefined && !coveredBy) {
      if (typeof entry.perRound === "number") {
        const dealt = deal(next, sheet, target, defenses, entry, entry.perRound);
        // A spent stoneskin is gone: its DR can't meet the next source.
        if (dealt.doc.live.activeBuffs.length !== next.live.activeBuffs.length) {
          sheet = compute(dealt.doc, refData);
          defenses = defensesOf(dealt.doc, refData, sheet, target);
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
  return { doc: withOngoing(next, target, list), hits };
}

export interface ClockResult {
  doc: CharacterDoc;
  /** Damage dealt by the clock, summed per kind and per victim. */
  hits: OngoingHit[];
}

/**
 * Advance the round clock and deal the ongoing damage each new round brings,
 * to the character and every tracked creature. Advancing five rounds is the
 * same as advancing one round five times, so an effect or a resistance running
 * out partway counts for the rounds it lasted.
 */
export function advanceClock(doc: CharacterDoc, refData: RefData, rounds = 1): ClockResult {
  const totals = new Map<string, OngoingHit>();
  let next = doc;
  let sheetDoc = doc;
  let sheet: DerivedSheet | undefined;
  for (let left = Math.max(0, Math.trunc(rounds)); left > 0; left--) {
    const targets = sufferers(next);
    if (targets.length === 0) {
      next = advanceRound(next, left).doc;
      break;
    }
    next = advanceRound(next).doc;
    for (const target of targets) {
      // Defenses only move when a buff or condition comes or goes, and the
      // last target may just have spent a ward.
      if (
        !sheet ||
        next.live.activeBuffs.length !== sheetDoc.live.activeBuffs.length ||
        next.live.conditions !== sheetDoc.live.conditions
      ) {
        sheet = compute(next, refData);
        sheetDoc = next;
      }
      const dealt = dealRound(next, sheet, refData, target);
      next = dealt.doc;
      for (const hit of dealt.hits) {
        const key = `${hit.target} ${hit.noun}`;
        const sum = totals.get(key)?.amount ?? 0;
        totals.set(key, { ...hit, amount: sum + hit.amount });
      }
    }
  }
  return { doc: next, hits: [...totals.values()] };
}

/**
 * Apply one owed roll, entered by the player, and take it off the count. It
 * meets the defenses up now, not the ones up in the round it was owed for.
 */
export function settleRoll(
  doc: CharacterDoc,
  refData: RefData,
  sheet: DerivedSheet,
  id: string,
  amount: number,
  target: OngoingTarget = "self",
): CharacterDoc {
  const entry = ongoingOf(doc, target).find((e) => e.id === id);
  if (!entry?.due) return doc;
  const defenses = defensesOf(doc, refData, sheet, target);
  const rolled = Math.max(0, Math.trunc(amount));
  const dealt = deal(doc, sheet, target, defenses, entry, rolled).doc;
  const due = entry.due - 1;
  return withOngoing(
    dealt,
    target,
    ongoingOf(dealt, target).flatMap((e) => {
      if (e.id !== id) return [e];
      if (due === 0 && e.remainingRounds === 0) return [];
      return [{ ...e, due: due > 0 ? due : undefined }];
    }),
  );
}

export interface ClockMessage {
  text: string;
  /** The first victim with a roll to enter, if any. */
  owedBy?: OngoingTarget;
}

/** What a player is told after the clock moved, or `undefined` when ongoing damage did nothing. */
export function clockMessage(
  before: CharacterDoc,
  { doc, hits }: ClockResult,
): ClockMessage | undefined {
  const parts: string[] = [];
  const rolls: string[] = [];
  let owedBy: OngoingTarget | undefined;
  for (const target of ONGOING_TARGETS) {
    const name = target === "self" ? undefined : creatureName(doc, target);
    const landed = hits.filter((hit) => hit.target === target && hit.amount > 0);
    if (landed.length > 0) {
      const sum = landed.map((hit) => `${hit.amount} ${hit.noun}`).join(" and ");
      parts.push(name ? `${name} took ${sum}` : `Took ${sum}`);
    }
    if (!name && before.live.hp.current !== doc.live.hp.current) {
      parts.push(`HP ${before.live.hp.current}→${doc.live.hp.current}`);
    }
    const owed = ongoingOf(doc, target)
      .filter((entry) => entry.due)
      .map(ongoingLabel);
    if (owed.length > 0) {
      owedBy ??= target;
      rolls.push(`Roll ${owed.join(" and ")}${name ? ` for ${name}` : ""}`);
    }
  }
  const text = [...parts, ...rolls].join(" · ");
  return text ? { text, owedBy } : undefined;
}
