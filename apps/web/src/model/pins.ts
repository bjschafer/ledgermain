/**
 * The Play tab's Pinned strip: `build.pins` are references, and everything
 * shown is re-resolved against the live doc and sheet. A pin whose source has
 * gone resolves `stale` (never to a neighbour); a spent source resolves
 * `depleted`, which disables its action.
 */

import {
  casterLevelForClass,
  effectiveCasterClassLevel,
  isItemActivationPoolId,
  metamagicDef,
  slaClaimedPoolIds,
  type DerivedResourcePool,
} from "@pf1/engine";
import type {
  CharacterDoc,
  DerivedSheet,
  DerivedSkill,
  Pin,
  PinRef,
  RefData,
  ResolvedWeaponAttack,
  SavedRoll,
  Spell,
  SpellVariantKey,
} from "@pf1/schema";

import { localId } from "./ids.js";
import { playItems, type PlayItem } from "./playItems.js";
import { resolveSavedRoll, ownedFeatSlugs, type ResolvedSavedRoll } from "./savedRolls.js";
import { flurryTwfChain } from "./twf.js";
import { hasImprovedUnarmedStrike, isUnarmedStrikeSource } from "./unarmedStrike.js";
import { skillName } from "./names.js";
import { remaining } from "./resources.js";
import {
  domainSecretWaivers,
  freeMetamagicPlan,
  freeMetamagicSources,
  type FreeMetamagicPlan,
} from "./freeMetamagic.js";
import { oppositionCost, preparedSpells, spellLevelMap } from "./preparedSpells.js";
import { findGroup, groupPrepared, sameVariant, type GroupableRow } from "./spellRows.js";
import {
  casterModelFor,
  castingDeltasFor,
  primaryCasterClassTag,
  spellSlotsByLevel,
} from "./spellcasting.js";

/** Past this many pins the panel says so, quietly. It never blocks a pin. */
export const PIN_SOFT_CAP = 8;

export type PinView =
  | { kind: "attack"; index: number; attack: ResolvedWeaponAttack }
  | { kind: "consumable"; item: PlayItem }
  | { kind: "resource"; key: string; left: number; max: number; pool?: DerivedResourcePool }
  | { kind: "skill"; skill: DerivedSkill }
  | { kind: "roll"; roll: SavedRoll; resolved: ResolvedSavedRoll }
  | { kind: "spell"; view: ResolvedSpellPin };

/** A resolved spell pin: the live group the variant key matches, plus what its action spends. */
export interface ResolvedSpellPin {
  /** Name of the spell at pin time (kept for the stale display). */
  name: string;
  variant: SpellVariantKey;
  /** Ready copies remaining across the group. */
  ready: number;
  /** The doc index the pinned Cast spends; undefined when every copy is spent. */
  next: number | undefined;
  spell: Spell | undefined;
  /** Display name of the applied metamagic, when the pin is a variant. */
  metamagicLabel: string;
  /** The caster level the spell detail (if shown) should use. */
  casterLevel: number;
  abilityMod: number;
  casterTag: string;
  /** Why this caster cannot cast right now (an unpaid patron sacrifice); the pin offers no cast. */
  blocked?: string;
}

export interface ResolvedPin {
  pin: Pin;
  /** Live display name, or the name saved at pin time when the source is gone. */
  label: string;
  /**
   * `stowed` is a live attack pin whose weapon is currently stowed: the pin
   * stays in `build.pins` (and keeps its index) but the Pinned strip hides it
   * until the weapon is readied again.
   */
  status: "ok" | "stale" | "depleted" | "stowed";
  /** Present unless `stale` or `stowed`. */
  view?: PinView;
}

/** What the UI hands over to pin or unpin: item kinds by current array index. */
export type PinTarget =
  | { kind: "attack"; index: number }
  | { kind: "consumable"; index: number }
  | Extract<PinRef, { kind: "resource" | "skill" | "roll" | "spell" }>;

function sameRef(a: PinRef, b: PinRef): boolean {
  switch (a.kind) {
    case "attack":
    case "consumable":
      return b.kind === a.kind && b.pinId === a.pinId;
    case "resource":
      return b.kind === "resource" && b.key === a.key;
    case "skill":
      return b.kind === "skill" && b.skillId === a.skillId;
    case "roll":
      return b.kind === "roll" && b.id === a.id;
    case "spell":
      return b.kind === "spell" && sameVariant(a.variant, b.variant);
  }
}

/**
 * The pin shape a stored spell pin is read as: the `variant` form writes always
 * use. Nothing in the wild ever stored the earlier flat spell shape (kind,
 * spellId, classTag?, slotKind?, metamagic?), but normalizing it keeps a
 * hand-edited or in-flight doc loadable: a missing `variant` is rebuilt from
 * the legacy fields.
 */
export function normalizePin(p: Pin): Pin {
  if (p.kind !== "spell" || p.variant) return p;

  const legacy = p as unknown as {
    kind: "spell";
    spellId: string;
    classTag?: string;
    slotKind?: "normal" | "domain" | "school";
    metamagic?: { slug: string; levels?: number }[] | string[];
  };
  const meta = legacy.metamagic?.map((m) =>
    typeof m === "string" ? m : `${m.slug}${m.levels === undefined ? "" : `:${m.levels}`}`,
  );
  return {
    kind: "spell",
    variant: {
      spellId: legacy.spellId,
      kind: legacy.slotKind ?? "normal",
      ...(legacy.classTag ? { classTag: legacy.classTag } : {}),
      metamagic: [...(meta ?? [])].sort().join("+"),
    },
    ...(p.label !== undefined ? { label: p.label } : {}),
  };
}

function itemPinId(doc: CharacterDoc, target: PinTarget & { index: number }): string | undefined {
  return target.kind === "attack"
    ? doc.build.weapons?.[target.index]?.pinId
    : doc.build.gear[target.index]?.pinId;
}

function refOf(doc: CharacterDoc, target: PinTarget): PinRef | undefined {
  if (target.kind === "attack" || target.kind === "consumable") {
    const pinId = itemPinId(doc, target);
    return pinId ? { kind: target.kind, pinId } : undefined;
  }
  if (target.kind === "spell") return { kind: "spell", variant: target.variant };
  return target;
}

export function isPinned(doc: CharacterDoc, target: PinTarget): boolean {
  const ref = refOf(doc, target);
  return ref !== undefined && (doc.build.pins ?? []).some((p) => sameRef(normalizePin(p), ref));
}

/** Stamp a fresh `pinId` on the weapon or gear row, unless it already has one. */
function withPinId(doc: CharacterDoc, kind: "attack" | "consumable", index: number): CharacterDoc {
  if (kind === "attack") {
    const weapons = doc.build.weapons ?? [];
    const w = weapons[index];
    if (!w || w.pinId) return doc;
    return {
      ...doc,
      build: {
        ...doc.build,
        weapons: weapons.map((x, i) => (i === index ? { ...x, pinId: localId("pin-") } : x)),
      },
    };
  }
  const g = doc.build.gear[index];
  if (!g || g.pinId) return doc;
  return {
    ...doc,
    build: {
      ...doc.build,
      gear: doc.build.gear.map((x, i) => (i === index ? { ...x, pinId: localId("pin-") } : x)),
    },
  };
}

/** Pin `target` (with `label` kept for a later stale display), or unpin it when already pinned. */
export function togglePin(doc: CharacterDoc, target: PinTarget, label: string): CharacterDoc {
  const pins = doc.build.pins ?? [];
  const existing = refOf(doc, target);
  if (existing && pins.some((p) => sameRef(normalizePin(p), existing))) {
    return setPins(
      doc,
      pins.filter((p) => !sameRef(normalizePin(p), existing)),
    );
  }
  const stamped =
    target.kind === "attack" || target.kind === "consumable"
      ? withPinId(doc, target.kind, target.index)
      : doc;
  const ref = refOf(stamped, target);
  if (!ref) return doc;
  return setPins(stamped, [...(stamped.build.pins ?? []), { ...ref, label }]);
}

function setPins(doc: CharacterDoc, pins: Pin[]): CharacterDoc {
  const { pins: _drop, ...build } = doc.build;
  return { ...doc, build: pins.length > 0 ? { ...build, pins } : build };
}

export function removePinAt(doc: CharacterDoc, at: number): CharacterDoc {
  const pins = doc.build.pins ?? [];
  if (at < 0 || at >= pins.length) return doc;
  return setPins(
    doc,
    pins.filter((_, i) => i !== at),
  );
}

/** Swap the pins at two stored indices; a no-op unless both exist. */
function movePinTo(doc: CharacterDoc, at: number, to: number): CharacterDoc {
  const pins = doc.build.pins ?? [];
  if (at < 0 || at >= pins.length || to < 0 || to >= pins.length || at === to) return doc;
  const next = [...pins];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return setPins(doc, next);
}

/**
 * Move the pin at `at` past its nearest VISIBLE neighbour. Stowed weapon pins
 * keep their stored slots but are hidden from the strip, so a plain one-slot
 * swap would trade places with an invisible pin and leave the visible order
 * unchanged. `visible` lists the stored indices currently shown, in order;
 * removal still addresses the stored `at`.
 */
export function movePinRelative(
  doc: CharacterDoc,
  at: number,
  by: -1 | 1,
  visible: readonly number[],
): CharacterDoc {
  const pos = visible.indexOf(at);
  if (pos < 0) return doc;
  const to = visible[pos + by];
  return to === undefined ? doc : movePinTo(doc, at, to);
}

/** The resource rows a player can see and spend: derived pools not owned by another panel, then manual pools. */
export interface ResourceRowModel {
  key: string;
  name: string;
  left: number;
  max: number;
  pool?: DerivedResourcePool;
}

export function visibleResourceRows(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  derived: readonly DerivedResourcePool[],
): ResourceRowModel[] {
  const claimed = slaClaimedPoolIds(sheet.spellLikeAbilities);
  const derivedIds = new Set(derived.map((p) => p.id));
  const rows: ResourceRowModel[] = derived
    .filter((pool) => !claimed.has(pool.id))
    .map((pool) => ({
      key: pool.id,
      name: pool.name,
      left: pool.max - (doc.live.resources[pool.id]?.used ?? 0),
      max: pool.max,
      pool,
    }));
  for (const [key, pool] of Object.entries(doc.live.resources)) {
    if (derivedIds.has(key) || isItemActivationPoolId(key)) continue;
    rows.push({ key, name: key, left: remaining(pool), max: pool.max });
  }
  return rows;
}

/**
 * The caster-class view details of a spell pin: which class the variant's
 * stored `classTag` refers to (undefined means the primary caster class) and
 * that class's caster level and casting modifier, resolved the same way the
 * Cast views do.
 */
function casterForVariant(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
  variant: SpellVariantKey,
): { casterTag: string; casterLevel: number; abilityMod: number } {
  const primary = primaryCasterClassTag(doc, refData);
  const casterTag = variant.classTag ?? primary ?? "cleric";
  const model = casterModelFor(casterTag);
  const effective = effectiveCasterClassLevel(doc, refData, casterTag);
  return {
    casterTag,
    casterLevel: casterLevelForClass(casterTag, effective),
    abilityMod: model ? sheet.abilities[model.ability].mod : 0,
  };
}

/**
 * Every prepared instance on the document as groupable rows, keeping each
 * one's original `live.spells.prepared` index (a pin may point into any
 * caster class's loadout, so unlike the per-class views nothing is filtered).
 * Slot level and cost come out only for the row model; a pin never spends by
 * slot level, only by the matched group's own indices.
 */
function preparedPinRows(doc: CharacterDoc, refData: RefData): GroupableRow[] {
  const rows: GroupableRow[] = [];
  for (const casterTag of new Set(
    preparedSpells(doc).map((p) => p.classTag ?? primaryCasterClassTag(doc, refData) ?? ""),
  )) {
    const levelMap = spellLevelMap(refData, casterTag);
    preparedSpells(doc).forEach((p, index) => {
      if ((p.classTag ?? primaryCasterClassTag(doc, refData) ?? "") !== casterTag) return;
      const spell = refData.spells[p.spellId];
      const baseLevel = levelMap.get(p.spellId) ?? 0;
      rows.push({
        index,
        spellId: p.spellId,
        name: spell?.name ?? p.spellId,
        expended: p.expended,
        cost: spell ? oppositionCost(spell, doc, refData) : 1,
        slotLevel: baseLevel,
        metamagic: p.metamagic ?? [],
        kind: p.kind ?? "normal",
        ...(p.classTag ? { classTag: p.classTag } : {}),
      });
    });
  }
  return rows;
}

/**
 * Display names of a variant's metamagic, from its canonical signature
 * string: each `slug` or `slug:levels` term becomes "Name" or "Name +levels"
 * (mirrors the Cast view's `metamagicNames`, which this cannot import without
 * dragging the row controls into the model layer).
 */
function metamagicLabelOf(signature: string): string {
  if (!signature) return "";
  return signature
    .split("+")
    .map((term) => {
      const [slug, levels] = term.split(":");
      const name = metamagicDef(slug ?? "")?.name ?? slug ?? "";
      return levels === undefined ? name : `${name} +${levels}`;
    })
    .join(", ");
}

export function resolvePins(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
  derivedPools: readonly DerivedResourcePool[],
): ResolvedPin[] {
  const pins = (doc.build.pins ?? []).map(normalizePin);
  if (pins.length === 0) return [];
  const rows = pins.some((p) => p.kind === "resource")
    ? visibleResourceRows(doc, sheet, derivedPools)
    : [];
  const items = pins.some((p) => p.kind === "consumable") ? playItems(doc, refData) : [];
  const owned = pins.some((p) => p.kind === "roll") ? ownedFeatSlugs(doc, refData) : undefined;
  const spellGroups = pins.some((p) => p.kind === "spell")
    ? groupPrepared(preparedPinRows(doc, refData))
    : [];

  return pins.map((pin): ResolvedPin => {
    const stale = (label: string): ResolvedPin => ({
      pin,
      label: pin.label ?? label,
      status: "stale",
    });
    switch (pin.kind) {
      case "attack": {
        const index = (doc.build.weapons ?? []).findIndex((w) => w.pinId === pin.pinId);
        const attack = sheet.attacks[index];
        if (index < 0 || !attack) return stale("Attack");
        if (attack.stowed) return { pin, label: attack.name, status: "stowed" };
        return { pin, label: attack.name, status: "ok", view: { kind: "attack", index, attack } };
      }
      case "consumable": {
        const at = doc.build.gear.findIndex((g) => g.pinId === pin.pinId);
        const item = items.find((i) => i.index === at);
        if (at < 0 || !item) return stale("Item");
        return {
          pin,
          label: item.name,
          status: item.left <= 0 ? "depleted" : "ok",
          view: { kind: "consumable", item },
        };
      }
      case "resource": {
        const row = rows.find((r) => r.key === pin.key);
        if (!row) return stale(pin.key);
        return {
          pin,
          label: row.name,
          status: row.left <= 0 ? "depleted" : "ok",
          view: { kind: "resource", key: row.key, left: row.left, max: row.max, pool: row.pool },
        };
      }
      case "skill": {
        const skill = sheet.skills[pin.skillId];
        if (!skill) return stale(skillName(pin.skillId));
        return { pin, label: skillName(skill.id), status: "ok", view: { kind: "skill", skill } };
      }
      case "roll": {
        const roll = (doc.build.savedRolls ?? []).find((r) => r.id === pin.id);
        if (!roll) return stale("Saved roll");
        const resolved = resolveSavedRoll(
          roll,
          sheet,
          owned!,
          flurryTwfChain(doc),
          hasImprovedUnarmedStrike(doc, refData) && isUnarmedStrikeSource(doc, roll.source),
        );
        if (resolved.stowed) return { pin, label: roll.label, status: "stowed" };
        if (resolved.missing) return stale(roll.label);
        return { pin, label: roll.label, status: "ok", view: { kind: "roll", roll, resolved } };
      }
      case "spell": {
        const spellName = refData.spells[pin.variant.spellId]?.name ?? pin.label ?? "Spell";
        const mm = metamagicLabelOf(pin.variant.metamagic);
        // A variant pin names its metamagic so two pins of one spell stay
        // apart in the strip.
        const name = mm ? `${spellName} (${mm})` : spellName;
        const group = findGroup(spellGroups, pin.variant);
        if (!group) return stale(name);
        const spell = refData.spells[group.rows[0]!.spellId];
        const caster = casterForVariant(doc, sheet, refData, pin.variant);
        const block = sheet.castingBlocked;
        const blocked =
          block && (!block.classTag || block.classTag === caster.casterTag)
            ? block.reason
            : undefined;
        return {
          pin,
          label: name,
          status: group.ready.length === 0 ? "depleted" : "ok",
          view: {
            kind: "spell",
            view: {
              name,
              variant: pin.variant,
              ready: group.ready.length,
              next: group.ready[0],
              spell,
              metamagicLabel: mm,
              casterLevel: caster.casterLevel,
              abilityMod: caster.abilityMod,
              casterTag: caster.casterTag,
              ...(blocked ? { blocked } : {}),
            },
          },
        };
      }
    }
  });
}

/**
 * The free-metamagic plan a pinned Cast spends, built the way the Cast view
 * builds its row's plan (same sources, armed set and slot ceiling), so either
 * button spends the same pool for the same copy.
 */
export function pinnedFreePlan(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
  pools: readonly DerivedResourcePool[],
  view: ResolvedSpellPin,
  isArmed: (sourceId: string) => boolean,
): FreeMetamagicPlan | undefined {
  const prepared = view.next === undefined ? undefined : preparedSpells(doc)[view.next];
  const model = casterModelFor(view.casterTag);
  if (!prepared || !model) return undefined;
  const sources = freeMetamagicSources(doc, refData, view.casterTag, pools);
  const slots = spellSlotsByLevel(
    model,
    effectiveCasterClassLevel(doc, refData, view.casterTag),
    sheet.abilities[model.ability].mod,
    doc.build.settings?.earlyBonusSpells,
    castingDeltasFor(sheet.castingAdjustments, view.casterTag, "slots"),
  );
  return freeMetamagicPlan({
    doc,
    sources,
    baseLevel: spellLevelMap(refData, view.casterTag).get(prepared.spellId) ?? 0,
    applied: prepared.metamagic ?? [],
    maxSlotLevel: slots.at(-1)?.level ?? 0,
    armedIds: new Set(sources.filter((s) => isArmed(s.id)).map((s) => s.id)),
    permanentlyWaived: domainSecretWaivers(doc).get(prepared.spellId),
  });
}
