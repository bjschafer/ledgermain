/** Equipped gear: each equipped item's own changes, plus item-set tiers. */
import type { Change, Item } from "@pf1/schema";

import { activeItemSetTiers } from "../item-sets.js";
import { type CollectContext, evalChange } from "./shared.js";

/** Every change on an equipped item, paired with its item. */
function equippedItemChanges({ doc, refData }: CollectContext): { item: Item; change: Change }[] {
  const out: { item: Item; change: Change }[] = [];
  for (const inst of doc.build.gear ?? []) {
    if (!inst.equipped || !inst.itemId) continue;
    const item = refData.items[inst.itemId];
    if (!item) continue;
    for (const change of item.changes) out.push({ item, change });
  }
  return out;
}

/** Equipped items. */
export function collectEquippedItems(ctx: CollectContext): void {
  for (const { item, change: ch } of equippedItemChanges(ctx)) emit(ctx, ch, item.name, item.id);

  const equippedNames = new Set<string>();
  for (const inst of ctx.doc.build.gear ?? []) {
    if (!inst.equipped || !inst.itemId) continue;
    const item = ctx.refData.items[inst.itemId];
    if (item) equippedNames.add(item.name);
  }
  for (const { name, worn, tier } of activeItemSetTiers(equippedNames)) {
    for (const ch of tier.changes) emit(ctx, ch, `${name} (${worn} pieces)`, `itemSet:${name}`);
  }
}

function emit(ctx: CollectContext, ch: Change, source: string, sourceId: string): void {
  evalChange(
    ch.formula,
    ctx.rollData,
    ch.target,
    ch.type,
    source,
    sourceId,
    ctx.out,
    ch.operator,
    ch.saveCategories,
    ch.maneuverCategories,
    ch.acCategories,
  );
}
