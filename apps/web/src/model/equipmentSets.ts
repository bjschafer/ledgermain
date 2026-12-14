/**
 * Named equipment sets (`build.equipmentSets`): save which gear is equipped and
 * which weapons are readied, then switch between setups from Play without
 * re-toggling rows by hand.
 *
 * A set stores only row ids and booleans. It never copies an item, its
 * charges, quantity or enhancement, so applying one cannot rewind ammunition
 * or refill a wand. Planning is pure: `planEquipmentSet` builds the candidate
 * document, the UI previews it through `model/sheetDelta.ts`, and Apply commits
 * that same candidate in one `update()` (one session-log line, one Undo).
 */
import { ITEM_ACTIVATIONS, itemActivationPoolId } from "@pf1/engine";
import type { Buff, CharacterDoc, EquipmentSet, EquipmentSetEntry, RefData } from "@pf1/schema";

import { removeBuff } from "./buffs.js";
import { gearInstanceName, gearItemSlot, gearSlotConflicts } from "./gearCategories.js";
import { localId } from "./ids.js";

/** Every saved set, in stored order. */
export function equipmentSets(doc: CharacterDoc): EquipmentSet[] {
  return doc.build.equipmentSets ?? [];
}

function withSets(doc: CharacterDoc, sets: EquipmentSet[]): CharacterDoc {
  if (sets.length === 0) {
    const { equipmentSets: _dropped, ...build } = doc.build;
    return { ...doc, build };
  }
  return { ...doc, build: { ...doc.build, equipmentSets: sets } };
}

/**
 * Give every gear and weapon row an `instanceId` if it lacks one. Runs on the
 * first save, so a document that never uses sets carries no ids. Stacking a
 * duplicate keeps the existing row (and its id); a new row never inherits one.
 */
export function stampEquipmentIds(doc: CharacterDoc): CharacterDoc {
  let changed = false;
  const gear = doc.build.gear.map((inst) => {
    if (inst.instanceId) return inst;
    changed = true;
    return { ...inst, instanceId: localId("gear-") };
  });
  const stored = doc.build.weapons;
  const weapons = stored?.map((w) => {
    if (w.instanceId) return w;
    changed = true;
    return { ...w, instanceId: localId("weapon-") };
  });
  if (!changed) return doc;
  return { ...doc, build: { ...doc.build, gear, ...(weapons ? { weapons } : {}) } };
}

/** The current state of every carried row, as set entries. */
function currentEntries(doc: CharacterDoc, refData: RefData): EquipmentSetEntry[] {
  const entries: EquipmentSetEntry[] = [];
  for (const inst of doc.build.gear) {
    if (!inst.instanceId) continue;
    entries.push({
      kind: "gear",
      instanceId: inst.instanceId,
      on: inst.equipped,
      label: gearInstanceName(inst, refData),
    });
  }
  for (const w of doc.build.weapons ?? []) {
    if (!w.instanceId) continue;
    entries.push({ kind: "weapon", instanceId: w.instanceId, on: !w.stowed, label: w.name });
  }
  return entries;
}

function sameEntries(a: readonly EquipmentSetEntry[], b: readonly EquipmentSetEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((entry, i) => {
      const other = b[i]!;
      return (
        entry.kind === other.kind &&
        entry.instanceId === other.instanceId &&
        entry.on === other.on &&
        entry.label === other.label
      );
    })
  );
}

/** Save the current equipped/readied choices under `name`. */
export function saveEquipmentSet(doc: CharacterDoc, refData: RefData, name: string): CharacterDoc {
  const trimmed = name.trim();
  if (!trimmed) return doc;
  const stamped = stampEquipmentIds(doc);
  const set: EquipmentSet = {
    id: localId("set-"),
    name: trimmed,
    entries: currentEntries(stamped, refData),
  };
  return withSets(stamped, [...equipmentSets(stamped), set]);
}

/** Overwrite `setId`'s entries with the current choices. */
export function updateEquipmentSet(
  doc: CharacterDoc,
  refData: RefData,
  setId: string,
): CharacterDoc {
  const sets = equipmentSets(doc);
  const at = sets.findIndex((s) => s.id === setId);
  if (at < 0) return doc;
  const stamped = stampEquipmentIds(doc);
  const entries = currentEntries(stamped, refData);
  if (sameEntries(sets[at]!.entries, entries)) return doc;
  const next = equipmentSets(stamped).map((s) => (s.id === setId ? { ...s, entries } : s));
  return withSets(stamped, next);
}

export function renameEquipmentSet(doc: CharacterDoc, setId: string, name: string): CharacterDoc {
  const trimmed = name.trim();
  if (!trimmed) return doc;
  const sets = equipmentSets(doc);
  if (!sets.some((s) => s.id === setId && s.name !== trimmed)) return doc;
  return withSets(
    doc,
    sets.map((s) => (s.id === setId ? { ...s, name: trimmed } : s)),
  );
}

export function deleteEquipmentSet(doc: CharacterDoc, setId: string): CharacterDoc {
  const sets = equipmentSets(doc);
  const next = sets.filter((s) => s.id !== setId);
  if (next.length === sets.length) return doc;
  return withSets(doc, next);
}

/** Index of the row an entry points at, or -1 once it was sold or removed. */
function rowIndex(doc: CharacterDoc, entry: EquipmentSetEntry): number {
  return entry.kind === "gear"
    ? doc.build.gear.findIndex((g) => g.instanceId === entry.instanceId)
    : (doc.build.weapons ?? []).findIndex((w) => w.instanceId === entry.instanceId);
}

/** "9 items · 1 missing", for the set row in Build and Play. */
export function equipmentSetSummary(doc: CharacterDoc, set: EquipmentSet): string {
  const missing = set.entries.filter((entry) => rowIndex(doc, entry) < 0).length;
  const items = `${set.entries.length} item${set.entries.length === 1 ? "" : "s"}`;
  return missing > 0 ? `${items} · ${missing} missing` : items;
}

/** Missing entries are skipped, so only a differing flag makes a set non-current. */
export function equipmentSetMatches(doc: CharacterDoc, set: EquipmentSet): boolean {
  return set.entries.every((entry) => {
    const at = rowIndex(doc, entry);
    if (at < 0) return true;
    if (entry.kind === "gear") return doc.build.gear[at]!.equipped === entry.on;
    const readied = !doc.build.weapons![at]!.stowed;
    return readied === entry.on;
  });
}

/** The word a set row uses for one state: gear on/off, weapons readied/stowed. */
export function stateWord(kind: "gear" | "weapon", on: boolean): string {
  if (kind === "weapon") return on ? "readied" : "stowed";
  return on ? "on" : "off";
}

/** One set entry as the Build menu's Inspect list shows it. */
export interface EquipmentSetInspectRow {
  kind: "gear" | "weapon";
  /** Live row name when it still exists, else the name saved with the set. */
  label: string;
  /** Saved target: equipped for gear, readied for a weapon. */
  on: boolean;
  /** The row's state right now; absent once the row is gone. */
  current?: boolean;
}

export function inspectEquipmentSet(
  doc: CharacterDoc,
  refData: RefData,
  set: EquipmentSet,
): EquipmentSetInspectRow[] {
  return set.entries.map((entry) => {
    const at = rowIndex(doc, entry);
    if (entry.kind === "gear") {
      const inst = at >= 0 ? doc.build.gear[at] : undefined;
      return {
        kind: "gear",
        on: entry.on,
        label: inst ? gearInstanceName(inst, refData) : (entry.label ?? "Item"),
        current: inst?.equipped,
      };
    }
    const w = at >= 0 ? doc.build.weapons?.[at] : undefined;
    return {
      kind: "weapon",
      on: entry.on,
      label: w ? w.name : (entry.label ?? "Weapon"),
      current: w ? !w.stowed : undefined,
    };
  });
}

/** One row whose flag the set would change. */
export interface EquipmentSetChange {
  kind: "gear" | "weapon";
  /** Index into `build.gear` / `build.weapons` in the current document. */
  index: number;
  label: string;
  /** Target state: equipped for gear, readied for a weapon. */
  on: boolean;
}

/** An entry whose row no longer exists. */
export interface EquipmentSetSkip {
  kind: "gear" | "weapon";
  /** The set entry's `instanceId`, unique within one plan; use as the list key. */
  instanceId: string;
  label: string;
}

/** A round-metered buff a set switch ends. */
export interface EquipmentSetEndedBuff {
  /** The active buff's instance id, unique within one plan; use as the list key. */
  instanceId: string;
  buff: string;
  item: string;
}

/** A body-slot clash the switch would introduce. Never blocks applying. */
export interface EquipmentSetConflict {
  /** Canonical slot id (`model/gearCategories.ts` `SLOT_LABEL` names it). */
  slot: string;
  /** Display names of every equipped item in that slot afterwards. */
  names: string[];
}

export interface EquipmentSetPlan {
  /** The document Apply commits. Reference-equal to `doc` when nothing moves. */
  candidate: CharacterDoc;
  changes: EquipmentSetChange[];
  skipped: EquipmentSetSkip[];
  /** Round-metered buffs removed because their shared activation pool is gone. */
  endedBuffs: EquipmentSetEndedBuff[];
  conflicts: EquipmentSetConflict[];
  /** Item-linked effects the set cannot switch off, one sentence each. */
  notes: string[];
}

/** The buff an item activation toggles, resolved the way `resources.ts` does. */
function linkedBuff(
  refData: RefData,
  def: { buff: string; buffSubType?: "item" },
): Buff | undefined {
  const subType = def.buffSubType ?? "spell";
  return Object.values(refData.buffs).find((b) => b.name === def.buff && b.subType === subType);
}

/**
 * The round-metered activation pools a document's equipped gear provides,
 * keyed by pool id. The engine shares one pool across copies of an item, so
 * this is a map of pools, not of rows.
 */
function roundMeteredPools(doc: CharacterDoc, refData: RefData): Map<string, string> {
  const pools = new Map<string, string>();
  for (const inst of doc.build.gear) {
    if (!inst.equipped || !inst.itemId) continue;
    const item = refData.items[inst.itemId];
    const def = item ? ITEM_ACTIVATIONS[item.name] : undefined;
    if (!item || def?.meter !== "round") continue;
    const poolId = itemActivationPoolId(item.id);
    if (!pools.has(poolId)) pools.set(poolId, gearInstanceName(inst, refData));
  }
  return pools;
}

/**
 * Work out what applying `set` would do: patch only the id-matched rows'
 * equipped/readied flags, end buffs whose round-metered pool is lost,
 * name every missing row, and flag any slot conflict the switch introduces.
 * Items acquired after the set was saved keep their own flags, so a new item
 * can surface as a conflict instead of being silently unequipped.
 */
export function planEquipmentSet(
  doc: CharacterDoc,
  refData: RefData,
  set: EquipmentSet,
): EquipmentSetPlan {
  const gear = [...doc.build.gear];
  const weapons = doc.build.weapons ? [...doc.build.weapons] : undefined;
  const changes: EquipmentSetChange[] = [];
  const skipped: EquipmentSetSkip[] = [];

  for (const entry of set.entries) {
    if (entry.kind === "gear") {
      const at = gear.findIndex((g) => g.instanceId === entry.instanceId);
      if (at < 0) {
        skipped.push({ kind: "gear", instanceId: entry.instanceId, label: entry.label ?? "Item" });
        continue;
      }
      const inst = gear[at]!;
      if (inst.equipped !== entry.on) {
        gear[at] = { ...inst, equipped: entry.on };
        changes.push({
          kind: "gear",
          index: at,
          label: gearInstanceName(inst, refData),
          on: entry.on,
        });
      }
    } else {
      const at = weapons?.findIndex((w) => w.instanceId === entry.instanceId) ?? -1;
      if (!weapons || at < 0) {
        skipped.push({
          kind: "weapon",
          instanceId: entry.instanceId,
          label: entry.label ?? "Weapon",
        });
        continue;
      }
      const w = weapons[at]!;
      const readied = !w.stowed;
      if (readied !== entry.on) {
        const next = { ...w };
        if (entry.on) delete next.stowed;
        else next.stowed = true;
        weapons[at] = next;
        changes.push({ kind: "weapon", index: at, label: w.name, on: entry.on });
      }
    }
  }

  let candidate =
    changes.length > 0
      ? {
          ...doc,
          build: {
            ...doc.build,
            ...(changes.some((c) => c.kind === "gear") ? { gear } : {}),
            ...(changes.some((c) => c.kind === "weapon") && weapons ? { weapons } : {}),
          },
        }
      : doc;

  const endedBuffs: EquipmentSetEndedBuff[] = [];
  const notes = new Set<string>();
  // The set only governs the rows it names; anything acquired since it was
  // saved stays as the player left it, and the preview says so.
  const referenced = new Set(set.entries.map((entry) => `${entry.kind}:${entry.instanceId}`));
  const extraOn =
    gear.filter((g) => g.equipped && (!g.instanceId || !referenced.has(`gear:${g.instanceId}`)))
      .length +
    (weapons ?? []).filter(
      (w) => !w.stowed && (!w.instanceId || !referenced.has(`weapon:${w.instanceId}`)),
    ).length;
  if (extraOn > 0) {
    notes.add(
      extraOn === 1
        ? "1 item not in this set keeps its current state."
        : `${extraOn} items not in this set keep their current state.`,
    );
  }
  for (const change of changes) {
    if (change.kind !== "gear" || change.on) continue;
    const inst = doc.build.gear[change.index]!;
    if (!inst.itemId) continue;
    const item = refData.items[inst.itemId];
    const def = item ? ITEM_ACTIVATIONS[item.name] : undefined;
    if (!item || !def || def.meter !== "use") continue;
    const buff = linkedBuff(refData, def);
    const active = buff ? doc.live.activeBuffs.find((b) => b.buffId === buff.id) : undefined;
    if (active) {
      notes.add(
        `${active.name} stays on: ${change.label} is use-metered, so a set can't switch it off.`,
      );
    }
  }

  // Copies of one item share a pool; do not end its buff while any copy supplies it.
  if (candidate.build.gear !== doc.build.gear && doc.live.activeBuffs.some((b) => b.drainsPool)) {
    const poolsBefore = roundMeteredPools(doc, refData);
    const poolsAfter = roundMeteredPools(candidate, refData);
    for (const buff of doc.live.activeBuffs) {
      if (!buff.drainsPool || poolsAfter.has(buff.drainsPool)) continue;
      const item = poolsBefore.get(buff.drainsPool);
      if (item === undefined) continue;
      candidate = removeBuff(candidate, buff.instanceId);
      endedBuffs.push({ instanceId: buff.instanceId, buff: buff.name, item });
    }
  }

  const conflicts = setConflicts(candidate, refData, set);
  return { candidate, changes, skipped, endedBuffs, conflicts, notes: [...notes] };
}

/**
 * Slot clashes in the candidate that involve an item the set keeps equipped.
 * A pre-existing clash is still worth showing: applying the set would leave it
 * in place, and the set is where the player looks before switching.
 */
function setConflicts(
  candidate: CharacterDoc,
  refData: RefData,
  set: EquipmentSet,
): EquipmentSetConflict[] {
  const clashing = gearSlotConflicts(candidate.build.gear, refData);
  if (clashing.size === 0) return [];
  const wanted = new Set(
    set.entries
      .filter((entry) => entry.kind === "gear" && entry.on)
      .map((entry) => entry.instanceId),
  );
  const bySlot = new Map<string, string[]>();
  for (const index of clashing) {
    const inst = candidate.build.gear[index];
    if (!inst?.instanceId || !wanted.has(inst.instanceId)) continue;
    const slot = gearItemSlot(inst, refData);
    if (!slot || bySlot.has(slot)) continue;
    bySlot.set(
      slot,
      candidate.build.gear
        .filter((g) => g.equipped && gearItemSlot(g, refData) === slot)
        .map((g) => gearInstanceName(g, refData)),
    );
  }
  return [...bySlot].map(([slot, names]) => ({ slot, names }));
}

/**
 * Apply `set` to the latest document: the candidate `planEquipmentSet`
 * describes, recomputed so a row edited while the preview was open can't leave
 * a stale patch behind. Returns `doc` unchanged when there is nothing to do.
 */
export function applyEquipmentSet(
  doc: CharacterDoc,
  refData: RefData,
  setId: string,
): CharacterDoc {
  const set = equipmentSets(doc).find((s) => s.id === setId);
  if (!set) return doc;
  return planEquipmentSet(doc, refData, set).candidate;
}
