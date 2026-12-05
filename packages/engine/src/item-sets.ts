/**
 * Magic item sets whose benefits grow with the number of pieces worn or
 * wielded together. Each set's own catalog entry describes the set; the
 * pieces are separate items, and only equipped ones count.
 *
 * Hand-authored because the vendored set entries carry the tiers as prose
 * only. Keyed by set name, pieces by item name: the vendored ids can shift on
 * a data-pipeline rebuild. Only the tiers' standing benefits are encoded; the
 * per-piece riders ("for every two additional pieces...") boost activated
 * powers and stay prose.
 */
import type { Change } from "@pf1/schema";

export interface ItemSetTier {
  /** Pieces that must be equipped. */
  pieces: number;
  /**
   * Everything the set grants at this count. A tier restates the lower tiers'
   * benefits it keeps, and only the highest tier reached applies: the sets
   * raise a bonus ("increases to +2") rather than add a second one of the
   * same type.
   */
  changes: readonly Change[];
}

export interface ItemSetDef {
  /** Item names of the pieces. */
  pieces: readonly string[];
  /** Ascending by `pieces`. */
  tiers: readonly ItemSetTier[];
}

const flag = (target: string): Change => ({ formula: "1", target, type: "untyped" });

const saveVs = (value: number, category: string): Change => ({
  formula: String(value),
  target: "allSavingThrows",
  type: "circumstance",
  saveCategories: [category],
});

const intimidate: Change = { formula: "1", target: "skill.int", type: "circumstance" };
const fireRes = (value: number): Change => ({
  formula: String(value),
  target: "eres.fire",
  type: "untyped",
});

export const ITEM_SETS: Readonly<Record<string, ItemSetDef>> = {
  // Chronicle of Legends p. 26.
  "Dread Demonic Armor": {
    pieces: [
      "Deliquescent Gloves",
      "Demon Armor",
      "Ring of Retribution",
      "Shadowform Belt",
      "Shirt of Immolation",
    ],
    tiers: [
      { pieces: 2, changes: [intimidate] },
      { pieces: 3, changes: [intimidate, fireRes(5)] },
      { pieces: 4, changes: [intimidate, fireRes(10)] },
      { pieces: 5, changes: [intimidate, fireRes(10), flag("imm.fire")] },
    ],
  },
  // Chronicle of Legends p. 27.
  "Pharasma's Command": {
    pieces: [
      "Cassock of the Clergy",
      "Deathwatch Eyes",
      "Ring of the Grasping Grave",
      "Spirit Blade",
      "Staff of Souls",
    ],
    tiers: [
      { pieces: 2, changes: [saveVs(1, "death")] },
      { pieces: 3, changes: [saveVs(1, "death"), saveVs(1, "energyDrain")] },
      { pieces: 4, changes: [saveVs(2, "death"), saveVs(2, "energyDrain")] },
      {
        pieces: 5,
        changes: [saveVs(2, "death"), saveVs(2, "energyDrain"), flag("immEffect.deathEffects")],
      },
    ],
  },
};

/**
 * The highest tier `equippedNames` reaches for each set, with the number of
 * distinct pieces counted. A second copy of one piece doesn't count twice.
 */
export function activeItemSetTiers(
  equippedNames: ReadonlySet<string>,
): { name: string; worn: number; tier: ItemSetTier }[] {
  const out: { name: string; worn: number; tier: ItemSetTier }[] = [];
  for (const [name, set] of Object.entries(ITEM_SETS)) {
    const worn = set.pieces.filter((p) => equippedNames.has(p)).length;
    let tier: ItemSetTier | undefined;
    for (const t of set.tiers) if (t.pieces <= worn) tier = t;
    if (tier) out.push({ name, worn, tier });
  }
  return out;
}
