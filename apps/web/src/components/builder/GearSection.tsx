import { useEffect, useMemo, useState } from "react";

import { armorReferenceHref, itemReferenceHref } from "../../model/referenceLinks.js";
import { ReferenceEntryLink } from "../ReferenceEntryLink.js";
import type { ArmorRef, Change, Item, ItemInstance, WornArmor } from "@pf1/schema";
import { armorPieceAcp, gearUnitWeight, unappliedChanges } from "@pf1/engine";

import { sectionStep } from "../../model/buildSections.js";
import {
  addCustomGearItem,
  addGearItem,
  addWornArmor,
  addWornArmorFromRef,
  type GearDetails,
  type MoneyField,
  removeGear,
  setGearCharges,
  setGearDetails,
  setGearEquipped,
  setGearQuantity,
  setMoney,
  updateGearItem,
} from "../../model/doc.js";
import {
  abilityNotes,
  type AbilityCatalogOption,
  type AbilityInfo,
  buildAbilityCatalog,
} from "../../model/abilities.js";
import { addKit, type Kit, listKits } from "../../model/kits.js";
import {
  armorQuote,
  customQuote,
  formatGp,
  itemQuote,
  kitQuote,
  type Quote,
} from "../../model/purchase.js";
import {
  CONSUMABLE_KINDS,
  type ConsumableEntry,
  type ConsumableKind,
  generateConsumables,
} from "../../model/consumables.js";
import {
  type CasterLevelChoice,
  craftableKinds,
  type CraftEntry,
  craftSources,
  generateCraftEntries,
  itemCreationFeatFor,
} from "../../model/crafting.js";
import {
  gearInstanceName,
  gearItemSlot,
  gearSlotConflicts,
  groupGearByCategory,
  SLOT_LABEL,
} from "../../model/gearCategories.js";
import { ARMOR_MATERIALS } from "../../model/materials.js";
import {
  armorRefMeta,
  changeLabel,
  consumableMeta,
  gp,
  itemMaxCharges,
  itemMeta,
  kitSummary,
} from "../../model/gearDisplay.js";
import { changeTargetLabel } from "../../model/names.js";
import { noteLines } from "../../model/rulesNotes.js";
import { usePayFromPurse } from "../../state/payFromPurse.js";
import { InfoTip } from "../InfoTip.js";
import { RulesNote } from "../RulesNote.js";
import { BagIcon } from "../icons.js";
import { AbilityPicker, toggleAbilityPick } from "./AbilityPicker.js";
import { addLabel, PayFromPurse, PriceTag, usePurchase } from "./PayFromPurse.js";
import { NumberField } from "./NumberField.js";
import { Panel } from "./Panel.js";
import { SearchMiss } from "./SearchMiss.js";
import type { BuilderProps } from "./types.js";
import { DeltaList, DeltaToggle, useDeltaPreview } from "./DeltaList.js";
import { ArmorForm, BLANK_ARMOR, ENHANCEMENT_OPTIONS } from "./gear/ArmorForm.js";
import { GearForm } from "./gear/GearForm.js";
import { EquipmentSetsMenu } from "./EquipmentSetsMenu.js";

/**
 * Compact "this item has effects the sheet can't apply" flag, shown when an
 * item's changes include a target `compute()` doesn't consume (see
 * `@pf1/engine`'s targets.ts) — e.g. Amulet of Mighty Fists' `nattack`/
 * `ndamage`, or Circlet of Persuasion's `chaChecks`. Non-blocking, matches
 * the existing `.soft` prose-prereq warning style. Manual armor entries have
 * no `changes` array to check, so they never show this badge.
 */
function PartialBadge({ changes }: { changes: readonly Change[] }) {
  const missing = unappliedChanges(changes);
  if (missing.length === 0) return null;
  const labels = missing.map((c) => changeTargetLabel(c.target));
  return (
    <InfoTip className="soft" content={`Not auto-applied: ${labels.join(", ")}`}>
      ⚠ partial
    </InfoTip>
  );
}

/**
 * The `badge-modeled` "M" every other picker uses, here marking an item whose
 * `changes[]` the sheet actually applies. It earns its place because the
 * picker browses the full published catalog: most of that catalog is imported
 * display-only, so without the badge there's nothing to distinguish a Cloak of
 * Resistance the sheet adds up from a Deck of Many Things it merely lists.
 */
function ModeledBadge({ changes }: { changes: readonly Change[] }) {
  if (changes.length === 0) return null;
  return (
    <span className="badge-modeled" title="The sheet applies this item's effect while equipped">
      M
    </span>
  );
}

/**
 * Small badge naming the wear slot a resolved gear item claims (e.g. "Neck",
 * "Ring"). `conflict` marks it when {@link gearSlotConflicts} found more
 * equipped items claiming the slot than PF1 allows (2 for rings, 1
 * otherwise) — a soft nudge only, since nothing here blocks equipping.
 */
function SlotBadge({ slot, conflict }: { slot: string; conflict: boolean }) {
  const label = SLOT_LABEL[slot] ?? slot;
  const title = conflict
    ? `${label} slot: more than one equipped item claims this slot. A character wears one item per slot, except rings (two).`
    : `${label} slot`;
  return (
    <span className={`badge-slot${conflict ? " badge-slot-conflict" : ""}`} title={title}>
      {label}
    </span>
  );
}

const MONEY_FIELDS: { field: MoneyField; label: string }[] = [
  { field: "pp", label: "pp" },
  { field: "gp", label: "gp" },
  { field: "sp", label: "sp" },
  { field: "cp", label: "cp" },
];

const BLANK_CUSTOM_GEAR = { name: "", weight: 0, price: 0, quantity: 1 };

type GearAddKind = "magic" | "kit" | "consumable" | "armor" | "custom";

const GEAR_ADD_KINDS: { kind: GearAddKind; label: string; title: string }[] = [
  {
    kind: "armor",
    label: "Armor / shield",
    title: "Worn armor or a shield, with enhancement and material",
  },
  { kind: "magic", label: "Magic item", title: "Rings, cloaks, belts and other wondrous items" },
  { kind: "consumable", label: "Potion / scroll / wand", title: "Buy or craft a spell consumable" },
  { kind: "kit", label: "Kit", title: "A bundle of adventuring gear" },
  {
    kind: "custom",
    label: "Custom gear",
    title: "Ammo, rations, rope, anything not in the catalog",
  },
];

export function GearSection({ doc, sheet, refData, update }: BuilderProps) {
  // Magic item picker state
  const [itemQuery, setItemQuery] = useState("");
  const [showItemPicker, setShowItemPicker] = useState(false);

  // Worn armor picker state — `showArmorPicker` opens the card;
  // `armorMode` toggles between "select" (search RefData) and "custom" (manual).
  const [showArmorPicker, setShowArmorPicker] = useState(false);
  const [armorMode, setArmorMode] = useState<"select" | "custom">("select");
  const [armorQuery, setArmorQuery] = useState("");
  const [armorEnhancement, setArmorEnhancement] = useState<number>(0);
  const [armorMaterial, setArmorMaterial] = useState<string>("steel");
  const [armorAbilities, setArmorAbilities] = useState<string[]>([]);
  const [armorAbilityInfo, setArmorAbilityInfo] = useState<AbilityInfo>({});
  const [armorMasterwork, setArmorMasterwork] = useState<boolean>(false);
  const [editingGearIndex, setEditingGearIndex] = useState<number | null>(null);

  // Custom mundane gear (ammo, rations, rope, ...) quick-add form.
  const [showCustomGear, setShowCustomGear] = useState(false);
  const [customGear, setCustomGear] = useState(BLANK_CUSTOM_GEAR);

  // Consumables picker — potions/scrolls/wands generated from the vendored
  // spell list rather than any static item pack.
  const [showConsumablePicker, setShowConsumablePicker] = useState(false);
  const [consumableKind, setConsumableKind] = useState<ConsumableKind>("potion");
  const [consumableQuery, setConsumableQuery] = useState("");

  // Craft side of the same picker — only reachable with the matching item-
  // creation feat. `craftCasterLevel` is a policy, not a fixed number: each
  // spell clamps it to its own legal range (see `resolveCraftCasterLevel`).
  const [consumableMode, setConsumableMode] = useState<"buy" | "craft">("buy");
  const [craftClassTag, setCraftClassTag] = useState<string | null>(null);
  const [craftCasterLevel, setCraftCasterLevel] = useState<CasterLevelChoice>("min");
  const [showUncastable, setShowUncastable] = useState(false);
  // Shared with every other add flow in the build, including the weapons
  // panel, so the choice to track spending is made once.
  const [payFromPurse] = usePayFromPurse();
  const purchase = usePurchase(update);
  const delta = useDeltaPreview(doc, sheet, refData);
  // An armor preview is for the options it was opened with; changing one hides
  // that block, so drop the candidate instead of recomputing it unseen.
  const closeDelta = delta.close;
  useEffect(() => {
    closeDelta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armorEnhancement, armorMaterial, armorAbilities, armorMasterwork]);

  // Kit picker — class kits expand to their packed gear.
  const [showKitPicker, setShowKitPicker] = useState(false);
  const [kitQuery, setKitQuery] = useState("");
  const openAddKind: GearAddKind | null = showItemPicker
    ? "magic"
    : showKitPicker
      ? "kit"
      : showConsumablePicker
        ? "consumable"
        : showArmorPicker
          ? "armor"
          : showCustomGear
            ? "custom"
            : null;
  /** Opens one add picker and closes the rest; `null` closes them all. */
  function openAdd(kind: GearAddKind | null) {
    delta.close();
    setShowItemPicker(kind === "magic");
    setShowKitPicker(kind === "kit");
    setShowConsumablePicker(kind === "consumable");
    setShowArmorPicker(kind === "armor");
    setShowCustomGear(kind === "custom");
  }

  const gear = doc.build.gear;
  const money = doc.live.money ?? {};
  const encumbrance = sheet.encumbrance;

  // Armor & Shields / Potions & Consumables / Magic Items / Adventuring Gear /
  // Other, in that order — see model/gearCategories.ts for the bucket rules.
  // Each entry keeps its original `build.gear` index so the row callbacks
  // below (equip, edit, remove, quantity, charges) keep addressing gear by
  // index after the flat list is split into sections.
  const gearGroups = useMemo(() => groupGearByCategory(gear, refData), [gear, refData]);
  const slotConflicts = useMemo(() => gearSlotConflicts(gear, refData), [gear, refData]);

  // Filtered items list for the magic-item picker
  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    return Object.values(refData.items)
      .filter((item) => !q || item.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 80);
  }, [refData.items, itemQuery]);

  // Filtered armors list for the worn-armor picker
  const filteredArmors = useMemo(() => {
    const q = armorQuery.trim().toLowerCase();
    return Object.values(refData.armors)
      .filter((a) => !q || a.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 80);
  }, [refData.armors, armorQuery]);

  // Ability catalog for the "select" armor/shield add flow, ahead of a
  // specific armor/shield being chosen from `filteredArmors` — so it isn't
  // narrowed to one slot yet (unlike ArmorForm's slot-aware filter).
  const armorRefAbilityCatalog = useMemo(
    () => buildAbilityCatalog(refData.itemAbilities),
    [refData],
  );
  const armorRefAbilityOptions = useMemo(
    () =>
      armorRefAbilityCatalog.options.filter(
        (o) => o.appliesTo.includes("armor") || o.appliesTo.includes("shield"),
      ),
    [armorRefAbilityCatalog],
  );

  // Generated consumables for the chosen kind, filtered by the spell-name
  // search. Regenerated only when the kind changes; the query is applied
  // cheaply on top.
  const filteredConsumables = useMemo(() => {
    const all = generateConsumables(refData.spells, consumableKind);
    const q = consumableQuery.trim().toLowerCase();
    return all.filter((c) => !q || c.spellName.toLowerCase().includes(q)).slice(0, 80);
  }, [refData.spells, consumableKind, consumableQuery]);

  // Which kinds the character holds the item-creation feat for, and which
  // caster class they'd be crafting as (multiclass casters get a chooser).
  const craftKinds = useMemo(() => craftableKinds(doc, refData), [doc, refData]);
  const sources = useMemo(() => craftSources(doc, refData, sheet), [doc, refData, sheet]);
  const craftSource = useMemo(
    () => sources.find((s) => s.classTag === craftClassTag) ?? sources[0],
    [sources, craftClassTag],
  );
  // Craft mode only actually engages for a kind whose feat is held; a kind
  // without it falls back to the market list rather than dead-ending.
  const crafting =
    consumableMode === "craft" && craftSource !== undefined && craftKinds.has(consumableKind);

  const filteredCraft = useMemo(() => {
    if (!crafting || !craftSource) return [];
    const all = generateCraftEntries(
      craftSource,
      refData.spells,
      consumableKind,
      craftCasterLevel,
      showUncastable,
    );
    const q = consumableQuery.trim().toLowerCase();
    return all.filter((c) => !q || c.spellName.toLowerCase().includes(q)).slice(0, 80);
  }, [
    crafting,
    craftSource,
    refData.spells,
    consumableKind,
    craftCasterLevel,
    showUncastable,
    consumableQuery,
  ]);

  // Kits are a small, fixed set (~40), so the whole list renders unfiltered
  // and there's no result cap to explain like the item/armor pickers have.
  const filteredKits = useMemo(() => {
    const q = kitQuery.trim().toLowerCase();
    return listKits(refData).filter((k) => !q || k.name.toLowerCase().includes(q));
  }, [refData, kitQuery]);

  function handleAddItem(item: Item) {
    purchase({
      name: item.name,
      quote: itemQuote(item),
      add: (d) => addGearItem(d, item.id, { stack: true }),
    });
    delta.close();
    setShowItemPicker(false);
    setItemQuery("");
  }

  function handleAddKit(kit: Kit) {
    purchase({
      name: kit.name,
      quote: kitQuote(kit, refData.items),
      add: (d) => addKit(d, kit.id, refData, { stack: true }),
    });
    delta.close();
    setShowKitPicker(false);
    setKitQuery("");
  }

  function handleAddConsumable(entry: ConsumableEntry) {
    purchase({
      name: entry.name,
      quote: { gp: entry.price },
      add: (d) =>
        addCustomGearItem(d, entry.name, {
          price: entry.price,
          charges: entry.charges,
          stack: true,
        }),
    });
    setShowConsumablePicker(false);
    setConsumableQuery("");
  }

  /**
   * A crafted item is worth its market price and costs half that to make, so
   * the gear row carries the former while the purse (optionally) loses the
   * latter.
   */
  function handleAddCraft(entry: CraftEntry) {
    purchase({
      name: entry.name,
      quote: { gp: entry.cost },
      verb: "crafted",
      alwaysAnnounce: true,
      add: (d) =>
        addCustomGearItem(d, entry.name, {
          price: entry.price,
          charges: entry.charges,
          stack: true,
        }),
    });
    setShowConsumablePicker(false);
    setConsumableQuery("");
  }

  /**
   * "Add to gear", or what it will cost when the purse is paying: the form is
   * the one add flow where the price is typed rather than looked up, so the
   * button is where the number can be confirmed before committing.
   */
  function customGearLabel(): string {
    const quote = customQuote(customGear.price, customGear.quantity);
    if (!payFromPurse || quote.gp == null) return "Add to gear";
    return `Buy for ${formatGp(quote.gp)} gp`;
  }

  function handleAddCustomGear() {
    purchase({
      name: customGear.name.trim() || "Custom gear",
      quote: customQuote(customGear.price, customGear.quantity),
      add: (d) =>
        addCustomGearItem(d, customGear.name, {
          weight: customGear.weight,
          price: customGear.price,
          quantity: customGear.quantity,
          stack: true,
        }),
    });
    setShowCustomGear(false);
    setCustomGear(BLANK_CUSTOM_GEAR);
  }

  function closeArmorPicker() {
    delta.close();
    setShowArmorPicker(false);
    setArmorMode("select");
    setArmorQuery("");
    setArmorEnhancement(0);
    setArmorMaterial("steel");
    setArmorAbilities([]);
    setArmorAbilityInfo({});
    setArmorMasterwork(false);
  }

  /** The name the gear row will carry, mirroring `addWornArmorFromRef`. */
  function armorPickName(a: ArmorRef): string {
    const material =
      armorMaterial === "steel"
        ? null
        : (ARMOR_MATERIALS.find((m) => m.id === armorMaterial)?.name ?? null);
    return [
      armorEnhancement === 0 && armorMasterwork ? "Masterwork" : null,
      material,
      a.name,
      armorEnhancement > 0 ? `+${armorEnhancement}` : null,
    ]
      .filter(Boolean)
      .join(" ");
  }

  /** What the suit as configured above the list would cost. */
  function armorRefQuote(a: ArmorRef): Quote {
    return armorQuote(
      a,
      {
        enhancement: armorEnhancement,
        masterwork: armorMasterwork,
        material: armorMaterial,
        abilities: armorAbilities,
      },
      armorRefAbilityCatalog,
    );
  }

  function handleAddArmorRef(armor: ArmorRef) {
    purchase({
      name: armorPickName(armor),
      quote: armorRefQuote(armor),
      add: (d) =>
        addWornArmorFromRef(
          d,
          armor,
          armorEnhancement,
          armorMaterial,
          armorAbilities,
          armorMasterwork,
          armorAbilityInfo,
        ),
    });
    closeArmorPicker();
  }

  function toggleArmorAbility(option: AbilityCatalogOption) {
    const result = toggleAbilityPick(
      armorAbilities,
      armorAbilityInfo,
      option,
      armorEnhancement,
      armorRefAbilityCatalog.info,
    );
    setArmorAbilities(result.abilities);
    setArmorAbilityInfo(result.abilityInfo);
  }

  function handleAddCustomArmor(armor: WornArmor, name: string) {
    const label = name || (armor.slot === "armor" ? "Worn Armor" : "Shield");
    update((d) => addWornArmor(d, armor, label));
    closeArmorPicker();
  }

  function handleEditArmor(index: number, armor: WornArmor, name: string) {
    const patch: Partial<ItemInstance> = { armor, name };
    update((d) => updateGearItem(d, index, patch));
    setEditingGearIndex(null);
  }

  function handleEditGear(index: number, details: GearDetails) {
    update((d) => setGearDetails(d, index, details));
    setEditingGearIndex(null);
  }

  /**
   * One gear row, addressed by its stable `build.gear` index `i` (not its
   * position within a category group) so equip/edit/remove/quantity/charges
   * callbacks stay correct after {@link groupGearByCategory} splits the flat
   * list into sections.
   */
  function renderGearRow(inst: ItemInstance, i: number) {
    const itemDef = inst.itemId ? refData.items[inst.itemId] : undefined;
    // A player-typed `name` wins over the vendored one — renaming a
    // RefData-linked item (e.g. "Wand of CLW (Sela's)") is part of the
    // "edit anything after creation" contract.
    const displayName = gearInstanceName(inst, refData);
    const changes = itemDef?.changes ?? [];
    const notes = noteLines(itemDef?.contextNotes);
    const unitWeight = gearUnitWeight(inst, refData);
    const unitPrice = inst.price ?? itemDef?.price;
    const qty = inst.quantity ?? 1;
    // The instance's own cap wins (a hand-corrected wand, or a
    // self-contained generated consumable); otherwise a vendored item
    // reads its cap from `uses.maxFormula`.
    const refMaxCharges = itemMaxCharges(itemDef);
    const maxCharges = inst.charges ?? refMaxCharges;
    const chargesUsed = Math.min(inst.chargesUsed ?? 0, maxCharges ?? Infinity);
    const slot = gearItemSlot(inst, refData);
    const previewKey = `gear:${i}`;
    const canPreview = inst.armor != null || changes.length > 0;
    const previewOpen = canPreview && delta.key === previewKey;

    if (editingGearIndex === i) {
      return (
        <div key={i} className="gear-row">
          {inst.armor ? (
            <ArmorForm
              initial={{ armor: inst.armor, name: inst.name ?? "" }}
              refData={refData}
              onSave={(armor, name) => handleEditArmor(i, armor, name)}
              onCancel={() => setEditingGearIndex(null)}
              saveLabel="Save changes"
            />
          ) : (
            <GearForm
              initial={{
                name: displayName,
                quantity: qty,
                weight: inst.weight ?? 0,
                price: inst.price ?? 0,
                charges: inst.charges ?? 0,
                chargesUsed: inst.chargesUsed ?? 0,
              }}
              refMeta={{
                weight: itemDef?.weight,
                price: itemDef?.price,
                charges: refMaxCharges ?? undefined,
              }}
              onSave={(details) => handleEditGear(i, details)}
              onCancel={() => setEditingGearIndex(null)}
            />
          )}
        </div>
      );
    }

    return (
      <div key={i} className={`gear-row${inst.equipped ? "" : " is-unequipped"}`}>
        <label className="gear-equip" title={inst.equipped ? "Unequip" : "Equip"}>
          <input
            type="checkbox"
            aria-label={`${displayName} equipped`}
            checked={inst.equipped}
            onChange={(e) => {
              delta.close();
              update((d) => setGearEquipped(d, i, e.target.checked));
            }}
          />
        </label>
        <div className="gear-main">
          <div className="gear-name">
            {displayName} {itemDef && <PartialBadge changes={changes} />}
            <ReferenceEntryLink
              href={
                inst.itemId
                  ? itemReferenceHref(refData, inst.itemId)
                  : armorReferenceHref(refData, inst.armorId)
              }
              subject={itemDef?.name ?? refData.armors[inst.armorId ?? ""]?.name ?? displayName}
            />{" "}
            {slot && <SlotBadge slot={slot} conflict={slotConflicts.has(i)} />}
          </div>
          {inst.armor && (
            <div className="gear-meta">
              AC +{inst.armor.ac}
              {inst.armor.enhancement ? ` +${inst.armor.enhancement} enh` : ""}
              {inst.armor.masterwork && !inst.armor.enhancement ? " · masterwork" : ""}
              {inst.armor.maxDex != null ? ` · max Dex +${inst.armor.maxDex}` : ""}
              {inst.armor.acp ? ` · ACP ${armorPieceAcp(inst.armor)}` : ""}
              {inst.armor.asf ? ` · ASF ${inst.armor.asf}%` : ""}
              {inst.armor.material ? ` · ${inst.armor.material}` : ""}
              {abilityNotes(inst.armor.abilities, inst.armor.abilityInfo)
                .map((n) => ` · ${n.note ? `${n.name} (${n.note})` : n.name}`)
                .join("")}
            </div>
          )}
          {inst.equipped && changes.length > 0 && (
            <div className="gear-changes">
              {changes.map((ch, ci) => (
                <span key={ci} className="gear-change">
                  {changeLabel(ch)}
                </span>
              ))}
            </div>
          )}
          {/* Conditional reminders ("+2 when concealing a small
              object"), never a number the sheet adds up — so they
              follow the equipped gate the item's `changes` do. */}
          {inst.equipped && notes.map((text, ni) => <RulesNote key={ni} text={text} />)}
          {(unitWeight > 0 || unitPrice) && (
            <div className="gear-meta">
              {unitWeight > 0 &&
                (qty > 1
                  ? `${unitWeight * qty} lb (${unitWeight} lb × ${qty})`
                  : `${unitWeight} lb`)}
              {unitWeight > 0 && unitPrice ? " · " : ""}
              {unitPrice ? `${unitPrice} gp` : ""}
            </div>
          )}
          {maxCharges != null && (
            <div className="gear-meta gear-charges">
              <span>
                charges: {maxCharges - chargesUsed}/{maxCharges}
              </span>
              <NumberField
                className="num"
                size={2}
                value={chargesUsed}
                min={0}
                max={maxCharges}
                commitOnChange
                onCommit={(n) => update((d) => setGearCharges(d, i, n))}
                aria-label={`${displayName} charges used`}
              />
            </div>
          )}
          {previewOpen && delta.preview ? <DeltaList preview={delta.preview} /> : null}
        </div>
        <div className="gear-actions">
          <label className="gear-qty" title="Quantity">
            <span className="hint">qty</span>
            <NumberField
              className="num"
              size={3}
              value={qty}
              min={0}
              max={99999}
              commitOnChange
              onCommit={(n) => update((d) => setGearQuantity(d, i, n))}
              aria-label={`${displayName} quantity`}
            />
          </label>
          {canPreview ? (
            <DeltaToggle
              open={previewOpen}
              onToggle={() =>
                delta.toggle(previewKey, (d) => setGearEquipped(d, i, !inst.equipped))
              }
              label={
                inst.equipped
                  ? `Preview unequipping ${displayName}`
                  : `Preview equipping ${displayName}`
              }
            />
          ) : null}
          <button
            type="button"
            className="pick-btn add"
            onClick={() => {
              delta.close();
              setShowArmorPicker(false);
              setEditingGearIndex(i);
            }}
            title={`Edit ${displayName}`}
          >
            Edit
          </button>
          <button
            type="button"
            className="pick-btn drop"
            onClick={() => {
              delta.close();
              update((d) => removeGear(d, i));
            }}
            title="Remove from gear"
          >
            Remove
          </button>
        </div>
      </div>
    );
  }

  return (
    <Panel
      title="Gear & Inventory"
      step={sectionStep("section-gear")}
      icon={<BagIcon />}
      storageKey="panel:Gear"
      defaultCollapsed={false}
      right={<EquipmentSetsMenu doc={doc} refData={refData} update={update} />}
    >
      {/* Wealth — always tracked, unlike encumbrance. */}
      <div className="wealth-row">
        <span className="eyebrow">Wealth</span>
        <div className="wealth-fields">
          {MONEY_FIELDS.map(({ field, label }) => (
            <label key={field} className="field wealth-field">
              <span>{label}</span>
              <NumberField
                className="num"
                size={5}
                value={money[field] ?? 0}
                min={0}
                max={9999999}
                commitOnChange
                onCommit={(n) => update((d) => setMoney(d, field, n))}
                aria-label={`${label} (coins)`}
              />
            </label>
          ))}
        </div>
      </div>

      {/* Load readout — only meaningful when the optional
          encumbrance rule is enabled in Settings; otherwise no UI at all. */}
      {encumbrance && (
        <div className={`load-row load-${encumbrance.tier}`}>
          <span className="eyebrow">Load</span>
          <div className="load-summary">
            <span className="load-weight num">{encumbrance.totalWeight} lb</span>
            <span className="load-thresholds hint">
              light ≤{encumbrance.thresholds.light} · medium ≤{encumbrance.thresholds.medium} ·
              heavy ≤{encumbrance.thresholds.heavy}
            </span>
            <span className={`chip display-only load-tier-badge load-tier-${encumbrance.tier}`}>
              {encumbrance.tier[0]!.toUpperCase()}
              {encumbrance.tier.slice(1)} load
            </span>
          </div>
          {encumbrance.tier !== "light" && (
            <p className="hint load-penalty-note">
              Max Dex +{encumbrance.maxDexCap} to AC · ACP {encumbrance.acp} · land speed reduced
            </p>
          )}
        </div>
      )}

      {/* Current gear list, split into Armor & Shields / Potions &
          Consumables / Magic Items / Adventuring Gear / Other so a backpack
          doesn't sit next to a suit of armor in one flat add-order list. */}
      {gear.length === 0 ? (
        <p className="empty">No gear added yet.</p>
      ) : (
        <div className="gear-list">
          {gearGroups.map((group) => (
            <div key={group.category} className="gear-group">
              <div className="gear-group-header">
                <span className="section-label">{group.label}</span>
                <span className="gear-group-count">{group.items.length}</span>
              </div>
              {group.items.map(({ inst, index }) => renderGearRow(inst, index))}
            </div>
          ))}
        </div>
      )}

      {/* One "Add" row choosing the kind; each kind's picker opens below it. */}
      <div className="gear-add-chooser" role="group" aria-label="Add to inventory">
        <span className="eyebrow">Add</span>
        <div className="chips">
          {GEAR_ADD_KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              className="chip"
              aria-pressed={openAddKind === k.kind}
              title={k.title}
              onClick={() => openAdd(openAddKind === k.kind ? null : k.kind)}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {/* Add magic item */}
      <div className="gear-add-row">
        {!showItemPicker ? null : (
          <div className="gear-picker">
            <p className="hint">
              Browses the full published catalog. Entries marked{" "}
              <span className="badge-modeled">M</span> have an effect the sheet applies while
              equipped; the rest are listed for reference, so their effect stays a table ruling.
            </p>
            <div className="gear-picker-head">
              <input
                className="search"
                type="text"
                placeholder="Search items…"
                value={itemQuery}
                onChange={(e) => setItemQuery(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  delta.close();
                  setShowItemPicker(false);
                  setItemQuery("");
                }}
              >
                Cancel
              </button>
            </div>
            <PayFromPurse doc={doc} />
            <div className="scroll">
              {filteredItems.length === 0 ? (
                itemQuery.trim() ? (
                  <SearchMiss query={itemQuery.trim()} picker="gear" />
                ) : (
                  <div className="empty">No items match.</div>
                )
              ) : (
                filteredItems.map((item) => {
                  const meta = itemMeta(item);
                  const previewKey = `item:${item.id}`;
                  const canPreview =
                    item.changes.length > 0 || (encumbrance != null && (item.weight ?? 0) > 0);
                  const hints =
                    item.changes.length > 0 &&
                    unappliedChanges(item.changes).length === item.changes.length
                      ? { noChange: "No number changes: the sheet does not apply this effect" }
                      : undefined;
                  return (
                    <div key={item.id} className="pick-row">
                      <div className="pmain">
                        <div className="pname">
                          {item.name}
                          <ModeledBadge changes={item.changes} />{" "}
                          <PartialBadge changes={item.changes} />
                        </div>
                        {(meta || item.changes.length > 0) && (
                          <div className="preq">
                            {meta && <span>{meta}</span>}
                            {item.changes.length > 0 && (
                              <span className="ck-met">
                                {item.changes.slice(0, 3).map((ch, i) => (
                                  <span key={i}>
                                    {i > 0 ? " · " : ""}
                                    {changeLabel(ch)}
                                  </span>
                                ))}
                                {item.changes.length > 3 ? (
                                  <span> +{item.changes.length - 3} more</span>
                                ) : null}
                              </span>
                            )}
                          </div>
                        )}
                        {noteLines(item.contextNotes).map((text, i) => (
                          <RulesNote key={i} text={text} />
                        ))}
                        {delta.key === previewKey && delta.preview ? (
                          <DeltaList preview={delta.preview} />
                        ) : null}
                      </div>
                      {canPreview ? (
                        <DeltaToggle
                          open={delta.key === previewKey}
                          onToggle={() =>
                            delta.toggle(
                              previewKey,
                              (d) => addGearItem(d, item.id, { stack: true }),
                              hints,
                            )
                          }
                          label={`Preview adding ${item.name}`}
                        />
                      ) : null}
                      <button
                        type="button"
                        className="pick-btn add"
                        onClick={() => handleAddItem(item)}
                      >
                        {addLabel(payFromPurse, itemQuote(item))}
                      </button>
                    </div>
                  );
                })
              )}
              {Object.keys(refData.items).length > 80 && filteredItems.length === 80 ? (
                <div className="empty">Showing first 80. Refine your search.</div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Add kit — a class kit expands into the gear it packs;
          the kit row itself is never added, since a container's weight and
          price already account for its contents. */}
      <div className="gear-add-row">
        {!showKitPicker ? null : (
          <div className="gear-picker">
            <div className="gear-picker-head">
              <input
                className="search"
                type="text"
                placeholder="Search kits…"
                value={kitQuery}
                onChange={(e) => setKitQuery(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  delta.close();
                  setShowKitPicker(false);
                  setKitQuery("");
                }}
              >
                Cancel
              </button>
            </div>
            <PayFromPurse doc={doc} />
            <div className="scroll">
              {filteredKits.length === 0 ? (
                <div className="empty">No kits match.</div>
              ) : (
                filteredKits.map((kit) => {
                  const previewKey = `kit:${kit.id}`;
                  const canPreview = kit.contents.some((entry) => {
                    const def = entry.itemId ? refData.items[entry.itemId] : undefined;
                    const weight = def?.weight ?? entry.weight ?? 0;
                    return (def?.changes.length ?? 0) > 0 || (encumbrance != null && weight > 0);
                  });
                  return (
                    <div key={kit.id} className="pick-row">
                      <div className="pmain">
                        <div className="pname">{kit.name}</div>
                        <div className="preq">
                          <span>{kitSummary(kit)}</span>
                          <PriceTag quote={kitQuote(kit, refData.items)} />
                        </div>
                        {delta.key === previewKey && delta.preview ? (
                          <DeltaList preview={delta.preview} />
                        ) : null}
                      </div>
                      {canPreview ? (
                        <DeltaToggle
                          open={delta.key === previewKey}
                          onToggle={() =>
                            delta.toggle(previewKey, (d) =>
                              addKit(d, kit.id, refData, { stack: true }),
                            )
                          }
                          label={`Preview adding ${kit.name}`}
                        />
                      ) : null}
                      <button
                        type="button"
                        className="pick-btn add"
                        onClick={() => handleAddKit(kit)}
                      >
                        {addLabel(payFromPurse, kitQuote(kit, refData.items))}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add consumable — potions/scrolls/wands derived from the
          vendored spell list, since Foundry ships no static consumable items.
          Picked entries become self-contained custom gear (name/price/charges
          on the instance), so nothing hits the engine. The Craft side of the
          toggle prices the same catalog for a character with the matching
          item-creation feat: their own spells, their own caster level, half
          price. See model/crafting.ts. */}
      <div className="gear-add-row">
        {!showConsumablePicker ? null : (
          <div className="gear-picker">
            <div className="gear-picker-head">
              <div className="kind-toggle" role="tablist" aria-label="Consumable type">
                {CONSUMABLE_KINDS.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    className="chip"
                    role="tab"
                    aria-selected={consumableKind === k.kind}
                    aria-pressed={consumableKind === k.kind}
                    onClick={() => setConsumableKind(k.kind)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              {craftKinds.size > 0 && craftSource !== undefined && (
                <div className="kind-toggle" role="tablist" aria-label="Buy or craft">
                  {(["buy", "craft"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className="chip"
                      role="tab"
                      aria-selected={consumableMode === mode}
                      aria-pressed={consumableMode === mode}
                      onClick={() => setConsumableMode(mode)}
                    >
                      {mode === "buy" ? "Buy" : "Craft"}
                    </button>
                  ))}
                </div>
              )}
              <input
                className="search"
                type="text"
                placeholder="Search spells…"
                value={consumableQuery}
                onChange={(e) => setConsumableQuery(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setShowConsumablePicker(false);
                  setConsumableQuery("");
                }}
              >
                Cancel
              </button>
            </div>

            <PayFromPurse doc={doc} />

            {consumableMode === "craft" && craftSource !== undefined && (
              <div className="picker-controls">
                {sources.length > 1 && (
                  <label className="field enh-field">
                    <span>Crafting as</span>
                    <select
                      value={craftSource.classTag}
                      onChange={(e) => setCraftClassTag(e.target.value)}
                    >
                      {sources.map((src) => (
                        <option key={src.classTag} value={src.classTag}>
                          {src.label} (CL {src.casterLevel})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="field enh-field">
                  <span>Caster level</span>
                  <select
                    value={String(craftCasterLevel)}
                    onChange={(e) =>
                      setCraftCasterLevel(e.target.value === "min" ? "min" : Number(e.target.value))
                    }
                  >
                    <option value="min">Minimum</option>
                    {Array.from({ length: craftSource.casterLevel }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        CL {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={showUncastable}
                    onChange={(e) => setShowUncastable(e.target.checked)}
                  />
                  <span>Show spells I can't cast</span>
                </label>
              </div>
            )}

            {consumableMode === "craft" && craftSource === undefined && (
              <p className="hint">
                No class on this build can cast yet, so there is nothing to craft from.
              </p>
            )}
            {consumableMode === "craft" && craftSource !== undefined && !crafting && (
              <p className="hint">
                {itemCreationFeatFor(consumableKind)?.featName} is needed to make these. Showing
                what a shop would sell instead.
              </p>
            )}
            {crafting && (
              <p className="hint">
                Creating costs half the market price and takes the listed time. Any material
                component is paid on top, in full. A prepared caster must have the spell prepared
                that day.
              </p>
            )}

            <div className="scroll">
              {crafting ? (
                filteredCraft.length === 0 ? (
                  <div className="empty">
                    {showUncastable
                      ? "No spells match."
                      : "No spells you can cast match. Try \u201cShow spells I can\u2019t cast\u201d."}
                  </div>
                ) : (
                  filteredCraft.map((entry) => (
                    <div key={entry.id} className="pick-row">
                      <div className="pmain">
                        <div className="pname">{entry.name}</div>
                        {/* Two lines, split by what they answer: what the item
                            is, then what making it takes. Both wrap, so each
                            stays short enough to avoid a dangling separator. */}
                        <div className="preq craft-meta">
                          <span>spell lvl {entry.spellLevel}</span>
                          <span>CL {entry.casterLevel}</span>
                          <span>worth {gp(entry.price)} gp</span>
                          {entry.charges != null ? <span>{entry.charges} charges</span> : null}
                        </div>
                        <div className="preq craft-meta">
                          <span>{gp(entry.cost)} gp to craft</span>
                          <span>{entry.time}</span>
                          <span>Spellcraft DC {entry.dc}</span>
                          {entry.needsMaterial ? (
                            <span className="soft">material component costs extra</span>
                          ) : null}
                          {!entry.castable ? (
                            <span className="ck-unmet">not on your spell list</span>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="pick-btn add"
                        onClick={() => handleAddCraft(entry)}
                      >
                        Craft
                      </button>
                    </div>
                  ))
                )
              ) : filteredConsumables.length === 0 ? (
                <div className="empty">No spells match.</div>
              ) : (
                filteredConsumables.map((entry) => (
                  <div key={entry.id} className="pick-row">
                    <div className="pmain">
                      <div className="pname">{entry.name}</div>
                      <div className="preq">
                        <span>{consumableMeta(entry)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="pick-btn add"
                      onClick={() => handleAddConsumable(entry)}
                    >
                      {addLabel(payFromPurse, { gp: entry.price })}
                    </button>
                  </div>
                ))
              )}
              {(crafting ? filteredCraft.length : filteredConsumables.length) === 80 ? (
                <div className="empty">Showing first 80. Refine your search.</div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Add worn armor / shield */}
      <div className="gear-add-row">
        {!showArmorPicker ? null : (
          <div className="gear-armor-form">
            <div className="gear-armor-head">
              <span className="eyebrow">
                {armorMode === "select" ? "Select Armor / Shield" : "Custom Armor / Shield"}
              </span>
              <div className="head-actions">
                {armorMode === "custom" && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setArmorMode("select")}
                  >
                    ← Back to list
                  </button>
                )}
                <button type="button" className="btn-ghost" onClick={closeArmorPicker}>
                  Cancel
                </button>
              </div>
            </div>

            {armorMode === "select" ? (
              <div className="gear-picker">
                <div className="gear-picker-head">
                  <input
                    className="search"
                    type="text"
                    placeholder="Search armor & shields…"
                    value={armorQuery}
                    onChange={(e) => setArmorQuery(e.target.value)}
                    autoFocus
                  />
                  <label className="field enh-field">
                    <span>Enh.</span>
                    <select
                      value={armorEnhancement}
                      onChange={(e) => setArmorEnhancement(Number(e.target.value))}
                    >
                      {ENHANCEMENT_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          +{n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field enh-field">
                    <span>Material</span>
                    <select
                      value={armorMaterial}
                      onChange={(e) => setArmorMaterial(e.target.value)}
                    >
                      {ARMOR_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field enh-field">
                    <span>Masterwork</span>
                    {armorEnhancement > 0 ? (
                      <p
                        className="field-implied compact"
                        title="Implied by the armor's magic enhancement bonus"
                      >
                        implied
                      </p>
                    ) : (
                      <button
                        type="button"
                        className="field-toggle compact"
                        aria-pressed={armorMasterwork}
                        onClick={() => setArmorMasterwork((v) => !v)}
                      >
                        {armorMasterwork ? "Yes" : "No"}
                      </button>
                    )}
                  </label>
                </div>
                <PayFromPurse doc={doc} />
                <div className="scroll">
                  {filteredArmors.length === 0 ? (
                    <div className="empty">No armor matches.</div>
                  ) : (
                    filteredArmors.map((a) => {
                      const previewKey = `armor:${a.id}:${armorEnhancement}:${armorMaterial}:${
                        armorMasterwork ? 1 : 0
                      }:${armorAbilities.join(",")}`;
                      return (
                        <div key={a.id} className="pick-row">
                          <div className="pmain">
                            <div className="pname">
                              {armorEnhancement === 0 && armorMasterwork ? "Masterwork " : ""}
                              {a.name}
                              {armorEnhancement > 0 ? ` +${armorEnhancement}` : ""}
                            </div>
                            <div className="preq">
                              <span>{armorRefMeta(a)}</span>
                              <span className="ck-met">AC +{a.ac}</span>
                              <PriceTag quote={armorRefQuote(a)} />
                            </div>
                            {delta.key === previewKey && delta.preview ? (
                              <DeltaList preview={delta.preview} />
                            ) : null}
                          </div>
                          <DeltaToggle
                            open={delta.key === previewKey}
                            onToggle={() =>
                              delta.toggle(previewKey, (d) =>
                                addWornArmorFromRef(
                                  d,
                                  a,
                                  armorEnhancement,
                                  armorMaterial,
                                  armorAbilities,
                                  armorMasterwork,
                                  armorAbilityInfo,
                                ),
                              )
                            }
                            label={`Preview adding ${armorPickName(a)}`}
                          />
                          <button
                            type="button"
                            className="pick-btn add"
                            onClick={() => handleAddArmorRef(a)}
                          >
                            {addLabel(payFromPurse, armorRefQuote(a))}
                          </button>
                        </div>
                      );
                    })
                  )}
                  {Object.keys(refData.armors).length > 80 && filteredArmors.length === 80 ? (
                    <div className="empty">Showing first 80. Refine your search.</div>
                  ) : null}
                </div>
                {/* Below the armor list, not above it: this configures
                    enchantments layered onto whichever armor row above gets
                    "Add" clicked, and reads as a distinct optional step only
                    once the base armor itself is unambiguous. */}
                <AbilityPicker
                  options={armorRefAbilityOptions}
                  selected={armorAbilities}
                  enhancement={armorEnhancement}
                  info={armorRefAbilityCatalog.info}
                  onToggle={toggleArmorAbility}
                  label="Magic special abilities"
                  intro="Enchantments added on top of the base armor, like Shadow or Fortification."
                />
                <button
                  type="button"
                  className="btn-ghost armor-custom-link"
                  onClick={() => setArmorMode("custom")}
                >
                  + Custom entry…
                </button>
              </div>
            ) : (
              <ArmorForm
                initial={BLANK_ARMOR}
                refData={refData}
                onSave={handleAddCustomArmor}
                onCancel={closeArmorPicker}
                saveLabel="Add to gear"
              />
            )}
          </div>
        )}
      </div>

      {/* Custom mundane gear — ammo, rations, rope, and anything
          else not in the vendored items pack. Weight/price are entered by
          hand since there's no RefData entry to look them up from. */}
      <div className="gear-add-row">
        {!showCustomGear ? null : (
          <div className="gear-armor-form">
            <div className="gear-armor-head">
              <span className="eyebrow">New Custom Gear</span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setShowCustomGear(false);
                  setCustomGear(BLANK_CUSTOM_GEAR);
                }}
              >
                Cancel
              </button>
            </div>
            <div className="gear-armor-grid">
              <label className="field">
                <span>Name</span>
                <input
                  type="text"
                  value={customGear.name}
                  placeholder="Arrows"
                  autoFocus
                  onChange={(e) => setCustomGear((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Quantity</span>
                <NumberField
                  value={customGear.quantity}
                  min={0}
                  max={99999}
                  commitOnChange
                  onCommit={(n) => setCustomGear((f) => ({ ...f, quantity: n }))}
                  aria-label="Quantity"
                />
              </label>
              <label className="field">
                <span>Unit weight (lb)</span>
                <input
                  type="number"
                  value={customGear.weight}
                  min={0}
                  step={0.1}
                  onChange={(e) => setCustomGear((f) => ({ ...f, weight: Number(e.target.value) }))}
                />
              </label>
              <label className="field">
                <span>Unit price (gp)</span>
                <input
                  type="number"
                  value={customGear.price}
                  min={0}
                  step={0.01}
                  onChange={(e) => setCustomGear((f) => ({ ...f, price: Number(e.target.value) }))}
                />
              </label>
            </div>
            <PayFromPurse doc={doc} />
            <button
              type="button"
              className="pick-btn add"
              disabled={!customGear.name.trim()}
              onClick={handleAddCustomGear}
            >
              {customGearLabel()}
            </button>
          </div>
        )}
      </div>
    </Panel>
  );
}
