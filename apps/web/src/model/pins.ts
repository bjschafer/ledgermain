/**
 * The Play tab's Pinned strip: `build.pins` are references, and everything
 * shown is re-resolved against the live doc and sheet. A pin whose source has
 * gone resolves `stale` (never to a neighbour); a spent source resolves
 * `depleted`, which disables its action.
 */

import { isItemActivationPoolId, slaClaimedPoolIds, type DerivedResourcePool } from "@pf1/engine";
import type {
  CharacterDoc,
  DerivedSheet,
  DerivedSkill,
  Pin,
  PinRef,
  RefData,
  ResolvedWeaponAttack,
  SavedRoll,
} from "@pf1/schema";

import { localId } from "./ids.js";
import { playItems, type PlayItem } from "./playItems.js";
import { resolveSavedRoll, ownedFeatSlugs, type ResolvedSavedRoll } from "./savedRolls.js";
import { flurryTwfChain } from "./twf.js";
import { hasImprovedUnarmedStrike, isUnarmedStrikeSource } from "./unarmedStrike.js";
import { skillName } from "./names.js";
import { remaining } from "./resources.js";

/** Past this many pins the panel says so, quietly. It never blocks a pin. */
export const PIN_SOFT_CAP = 8;

export type PinView =
  | { kind: "attack"; index: number; attack: ResolvedWeaponAttack }
  | { kind: "consumable"; item: PlayItem }
  | { kind: "resource"; key: string; left: number; max: number; pool?: DerivedResourcePool }
  | { kind: "skill"; skill: DerivedSkill }
  | { kind: "roll"; roll: SavedRoll; resolved: ResolvedSavedRoll };

export interface ResolvedPin {
  pin: Pin;
  /** Live display name, or the name saved at pin time when the source is gone. */
  label: string;
  status: "ok" | "stale" | "depleted";
  /** Present unless `stale`. */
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
      return (
        b.kind === "spell" &&
        b.spellId === a.spellId &&
        b.classTag === a.classTag &&
        b.slotKind === a.slotKind &&
        (b.metamagic ?? []).join(",") === (a.metamagic ?? []).join(",")
      );
  }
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
  return target;
}

export function isPinned(doc: CharacterDoc, target: PinTarget): boolean {
  const ref = refOf(doc, target);
  return ref !== undefined && (doc.build.pins ?? []).some((p) => sameRef(p, ref));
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
  if (existing && pins.some((p) => sameRef(p, existing))) {
    return setPins(
      doc,
      pins.filter((p) => !sameRef(p, existing)),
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

/** Swap the pin at `at` with its neighbour `by` places away (-1 up, +1 down). */
export function movePin(doc: CharacterDoc, at: number, by: -1 | 1): CharacterDoc {
  const pins = doc.build.pins ?? [];
  const to = at + by;
  if (at < 0 || at >= pins.length || to < 0 || to >= pins.length) return doc;
  const next = [...pins];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return setPins(doc, next);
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

export function resolvePins(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
  derivedPools: readonly DerivedResourcePool[],
): ResolvedPin[] {
  const pins = doc.build.pins ?? [];
  if (pins.length === 0) return [];
  const rows = pins.some((p) => p.kind === "resource")
    ? visibleResourceRows(doc, sheet, derivedPools)
    : [];
  const items = pins.some((p) => p.kind === "consumable") ? playItems(doc, refData) : [];
  const owned = pins.some((p) => p.kind === "roll") ? ownedFeatSlugs(doc, refData) : undefined;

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
        if (resolved.missing) return stale(roll.label);
        return { pin, label: roll.label, status: "ok", view: { kind: "roll", roll, resolved } };
      }
      case "spell":
        // Spell pins resolve through the Cast/Prepare grouping model, which lands separately (#245).
        return stale("Spell");
    }
  });
}
