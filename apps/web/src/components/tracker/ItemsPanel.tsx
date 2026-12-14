import { FeatureDescription } from "../builder/ClassFeaturesList.js";
import { itemReferenceHref } from "../../model/referenceLinks.js";
import { Panel } from "../builder/Panel.js";
import { ReferenceEntryLink } from "../ReferenceEntryLink.js";
import { BagIcon } from "../icons.js";
import { PinToggle } from "./PinToggle.js";
import { itemActions } from "./itemActions.js";
import { ApplyBuffButton, type ApplyBuffWording } from "./spells/rowControls.js";
import { playItems, selfUseLine, spendItem, type PlayItem } from "../../model/playItems.js";
import { buffsForSpell } from "../../model/spellBuffs.js";
import type { BuilderProps } from "../builder/types.js";

function selfUseWording(item: PlayItem): ApplyBuffWording {
  const cost = item.track === "charges" ? "spends a charge" : "uses one up";
  return {
    verb: "Use",
    cost,
    kept: "the item stays used",
    subject: item.name,
    exhausted: "None left.",
  };
}

/** "Use on self" for a generated consumable whose spell has a buff; nothing otherwise. */
export function ItemSelfUse({
  item,
  doc,
  refData,
  update,
}: Pick<BuilderProps, "doc" | "refData" | "update"> & { item: PlayItem }) {
  if (!item.castsSpell || buffsForSpell(item.castsSpell.spell, refData).length === 0) return null;
  return (
    <div className="res-body">
      <div className="res-linked-buffs">
        <ApplyBuffButton
          spell={item.castsSpell.spell}
          refData={refData}
          doc={doc}
          update={update}
          casterLevel={item.castsSpell.casterLevel}
          onCast={(d) => spendItem(d, item)}
          castExhausted={item.left <= 0}
          wording={selfUseWording(item)}
          logAs={(buff, rounds) => ({
            text: selfUseLine(item, buff.name, rounds),
            tone: "neutral",
            kind: "item",
          })}
        />
      </div>
    </div>
  );
}

/**
 * Potions, scrolls, wands, and the rest of the carried gear that gets used up,
 * spent straight from the inventory (`model/playItems.ts`). Adding or removing
 * an item stays on the Build tab; this only moves the counts. A generated
 * consumable whose spell has a buff also offers "Use on self": use it on yourself,
 * spending it and applying the buff at the item's caster level.
 */
export function ItemsPanel({ doc, refData, update }: BuilderProps) {
  const items = playItems(doc, refData);

  const { spend, restore } = itemActions(update);

  // Two stacks can share a display name (same potion bought at a different
  // price); the stack number keeps their Use/Add buttons apart.
  const nameCounts = new Map<string, number>();
  for (const item of items) nameCounts.set(item.name, (nameCounts.get(item.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  const spokenNames = new Map<number, string>();
  for (const item of items) {
    const n = (seen.get(item.name) ?? 0) + 1;
    seen.set(item.name, n);
    if ((nameCounts.get(item.name) ?? 0) > 1) {
      spokenNames.set(item.index, `${item.name} (stack ${n})`);
    }
  }

  return (
    <Panel title="Items" icon={<BagIcon />} storageKey="panel:Items">
      {items.length === 0 ? (
        <div className="empty">
          No potions, scrolls, wands, or other consumables yet: add them to your gear in the Build
          tab.
        </div>
      ) : (
        <div className="res-list">
          {items.map((item) => (
            <div key={item.index} className="res-row pool-row">
              <div className="res-head">
                <span className="res-name">{item.name}</span>
                {item.per ? <span className="res-sub">per {item.per}</span> : null}
                <PinToggle
                  doc={doc}
                  update={update}
                  target={{ kind: "consumable", index: item.index }}
                  name={item.name}
                />
              </div>
              <div className="res-count num">
                {item.left}
                {item.max != null ? (
                  <>
                    <span className="res-slash">/</span>
                    {item.max}
                  </>
                ) : (
                  <span className="res-slash">{" left"}</span>
                )}
              </div>
              <div className="res-btns">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => spend(item)}
                  disabled={item.left <= 0}
                  aria-label={`use ${spokenNames.get(item.index) ?? item.name}`}
                  title={item.track === "charges" ? "Use a charge" : "Use one"}
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => restore(item)}
                  disabled={item.max != null && item.left >= item.max}
                  aria-label={`${item.track === "charges" ? "restore" : "add"} ${spokenNames.get(item.index) ?? item.name}`}
                  title={item.track === "charges" ? "Restore a charge" : "Add one"}
                >
                  +
                </button>
              </div>
              <ItemSelfUse item={item} doc={doc} refData={refData} update={update} />
              <ReferenceEntryLink
                className="res-ref-link"
                href={itemReferenceHref(refData, doc.build.gear[item.index]?.itemId)}
                subject={item.name}
              />
              {item.description ? (
                <div className="res-body">
                  <FeatureDescription html={item.description} />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
