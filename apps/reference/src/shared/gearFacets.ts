/**
 * The equipment collections' filterable facts: one price model shared by items,
 * weapons and armor, plus each collection's own categories.
 *
 * Prices are stored in hundredths of a gp (cp), so a 1 sp dagger and a 0.01 gp
 * trinket compare exactly and an inclusive bound is truly inclusive. A zero
 * code means "no price recorded" and never reads as free.
 *
 * Facts ride in the low six bits of one integer per row, with the price code
 * above them, so a row with nothing recorded is simply 0 and carries no
 * `rowMeta` string at all.
 */

import type { ArmorRef, Item, WeaponRef } from "@pf1/schema";

import { formatPrice } from "./format.js";
import type { IndexEntry } from "./indexCodec.js";

/* ------------------------------------------------------------------ price -- */

/** The gp breakpoints both price selects offer; one list for every equipment collection. */
export const PRICE_BOUNDS = [
  0, 1, 5, 10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000,
] as const;

/** A price restriction: an offered breakpoint in gp, or an open bound. */
export interface PriceBounds {
  min: number | null;
  max: number | null;
}

/** The offered breakpoint `text` names, or null off the scale (a stale or hand-typed link). */
export function priceChoice(text: string | null): number | null {
  if (text === null || !/^\d{1,6}$/.test(text)) return null;
  const value = Number(text);
  return (PRICE_BOUNDS as readonly number[]).includes(value) ? value : null;
}

/** A bound as a player reads it, e.g. `5,000 gp`. */
export function priceBoundLabel(bound: number): string {
  return formatPrice(bound)!;
}

/** Hundredths of a gp, exact for every price the vendored data records. */
export function priceCp(price: number | undefined): number | null {
  return price === undefined ? null : Math.round(price * 100);
}

/** Facts occupy six low bits; the price code sits above them so 0 means "nothing recorded". */
const FACTS_RADIX = 64;

/** One integer per gear row: price code plus the collection's packed facts. */
export function encodeGearBits(price: number | undefined, facts: number): number {
  if (!Number.isInteger(facts) || facts < 0 || facts >= FACTS_RADIX) {
    throw new Error(`gear facts ${facts} do not fit six bits`);
  }
  if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
    throw new Error(`price ${price} is not a non-negative gp amount`);
  }
  const code = price === undefined ? 0 : Math.round(price * 100) + 1;
  return code * FACTS_RADIX + facts;
}

/** The row's price in hundredths of a gp, or null when it records none. */
export function gearPriceCp(bits: number): number | null {
  const code = Math.floor(bits / FACTS_RADIX);
  return code === 0 ? null : code - 1;
}

/** The collection-specific facts packed below the price code. */
export function gearFacts(bits: number): number {
  return bits % FACTS_RADIX;
}

/** Whether a row's recorded price passes inclusive bounds; an unpriced row never passes. */
export function priceFacetMatches(price: number | null, { min, max }: PriceBounds): boolean {
  if (min === null && max === null) return true;
  if (price === null) return false;
  if (min !== null && max !== null && min > max) return false;
  if (min !== null && price < min * 100) return false;
  if (max !== null && price > max * 100) return false;
  return true;
}

/** The bounds as one short label, e.g. `5,000 gp`, `100 gp to 5,000 gp`, `up to 50 gp`. */
export function priceLabel({ min, max }: PriceBounds): string | null {
  if (min === null && max === null) return null;
  if (min !== null && max !== null) {
    return min === max
      ? priceBoundLabel(min)
      : `${priceBoundLabel(min)} to ${priceBoundLabel(max)}`;
  }
  return min !== null ? `${priceBoundLabel(min)} and up` : `up to ${priceBoundLabel(max!)}`;
}

/** What the price bounds cannot answer, when they cannot. */
export interface PriceRangeProblem {
  kind: "inverted";
  message: string;
}

export function priceRangeProblem({ min, max }: PriceBounds): PriceRangeProblem | null {
  if (min === null || max === null || min <= max) return null;
  return {
    kind: "inverted",
    message: "The minimum price is above the maximum, so nothing matches.",
  };
}

/* ------------------------------------------------------------------ items -- */

/**
 * The exact slot values the Items collection offers. Compound recorded slots
 * ("neck or shoulders") match no single slot, and a missing slot is unknown,
 * never slotless.
 */
export const ITEM_SLOTS = [
  "head",
  "headband",
  "eyes",
  "shoulders",
  "neck",
  "chest",
  "body",
  "armor",
  "belt",
  "wrists",
  "hands",
  "ring",
  "feet",
  "clothing",
  "weapon",
  "shield",
  "slotless",
] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];

export const ITEM_SLOT_LABEL: Record<ItemSlot, string> = {
  head: "Head",
  headband: "Headband",
  eyes: "Eyes",
  shoulders: "Shoulders",
  neck: "Neck",
  chest: "Chest",
  body: "Body",
  armor: "Armor",
  belt: "Belt",
  wrists: "Wrists",
  hands: "Hands",
  ring: "Ring",
  feet: "Feet",
  clothing: "Clothing",
  weapon: "Weapon",
  shield: "Shield",
  slotless: "Slotless",
};

export const ITEM_MAGIC_VALUES = ["magic", "mundane"] as const;
export type ItemMagic = (typeof ITEM_MAGIC_VALUES)[number];

export const ITEM_MAGIC_LABEL: Record<ItemMagic, string> = {
  magic: "Magical",
  mundane: "Mundane",
};

export interface ItemFacets extends PriceBounds {
  slot: ItemSlot | null;
  magic: ItemMagic | null;
}

/**
 * Subtypes that are magic by category even when a vendored copy omits its aura
 * and caster level (the symbiosis implants under wondrous). Potions are left
 * out: the one vendored potion is a nonmagical fake.
 */
const MAGIC_SUBTYPES: Record<string, true> = {
  wondrous: true,
  rod: true,
  staff: true,
  artifact: true,
  weapon: true,
  armor: true,
};

/** Canonical magic status: an aura, a caster level, or a magic-item subtype. */
export function isMagicItem(item: Pick<Item, "aura" | "cl" | "subType">): boolean {
  return (
    item.aura !== undefined ||
    item.cl !== undefined ||
    (item.subType !== undefined && Object.hasOwn(MAGIC_SUBTYPES, item.subType))
  );
}

/** Singular and synonym spellings a handful of vendored items print for an offered slot. */
const SLOT_ALIASES: Record<string, ItemSlot> = {
  waist: "belt",
  shoulder: "shoulders",
  cloak: "shoulders",
  eye: "eyes",
  amulet: "neck",
};

function itemSlotCode(slot: string | undefined): number {
  if (slot === undefined) return 0;
  const canonical = Object.hasOwn(SLOT_ALIASES, slot) ? SLOT_ALIASES[slot]! : slot;
  const at = (ITEM_SLOTS as readonly string[]).indexOf(canonical);
  return at < 0 ? 0 : at + 1;
}

export function itemSearchBits(
  item: Pick<Item, "price" | "slot" | "subType" | "aura" | "cl" | "contents">,
): number {
  const facts = (isMagicItem(item) ? 1 : 0) | (itemSlotCode(item.slot) << 1);
  // A kit records 0 gp and prices its contents separately: unknown, not free.
  const kitWithoutPrice = item.price === 0 && (item.contents?.length ?? 0) > 0;
  return encodeGearBits(kitWithoutPrice ? undefined : item.price, facts);
}

/** The row's exact body slot, or null when it records none or a compound one. */
export function itemSlot(bits: number): ItemSlot | null {
  const code = gearFacts(bits) >> 1;
  return code === 0 ? null : (ITEM_SLOTS[code - 1] ?? null);
}

export function itemMagic(bits: number): boolean {
  return (gearFacts(bits) & 1) === 1;
}

export function itemFacetMatches(bits: number, facets: ItemFacets): boolean {
  if (!priceFacetMatches(gearPriceCp(bits), facets)) return false;
  if (facets.slot !== null && itemSlot(bits) !== facets.slot) return false;
  if (facets.magic !== null && itemMagic(bits) !== (facets.magic === "magic")) return false;
  return true;
}

export function knownItemSlot(value: string | null): ItemSlot | null {
  return value !== null && (ITEM_SLOTS as readonly string[]).includes(value)
    ? (value as ItemSlot)
    : null;
}

export function knownItemMagic(value: string | null): ItemMagic | null {
  return value !== null && (ITEM_MAGIC_VALUES as readonly string[]).includes(value)
    ? (value as ItemMagic)
    : null;
}

/** The slots some item in the loaded index carries, in control order, with counts. */
export function itemSlotCounts(
  entries: readonly IndexEntry[],
): { slot: ItemSlot; count: number }[] {
  const counts = new Map<ItemSlot, number>();
  for (const entry of entries) {
    if (entry.collection !== "items") continue;
    const slot = itemSlot(entry.itemBits ?? 0);
    if (slot !== null) counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }
  return ITEM_SLOTS.flatMap((slot) => {
    const count = counts.get(slot);
    return count === undefined ? [] : [{ slot, count }];
  });
}

export function itemActive(facets: ItemFacets): string[] {
  return [
    priceLabel(facets),
    facets.slot === null ? null : ITEM_SLOT_LABEL[facets.slot],
    facets.magic === null ? null : ITEM_MAGIC_LABEL[facets.magic],
  ].filter((part): part is string => part !== null);
}

/* ---------------------------------------------------------------- weapons -- */

export const WEAPON_PROFICIENCIES = ["simple", "martial", "exotic"] as const;
export type WeaponProficiency = (typeof WEAPON_PROFICIENCIES)[number];

export const WEAPON_PROFICIENCY_LABEL: Record<WeaponProficiency, string> = {
  simple: "Simple",
  martial: "Martial",
  exotic: "Exotic",
};

export const WEAPON_CATEGORIES = ["melee", "ranged"] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

export const WEAPON_CATEGORY_LABEL: Record<WeaponCategory, string> = {
  melee: "Melee",
  ranged: "Ranged",
};

export interface WeaponFacets extends PriceBounds {
  proficiency: WeaponProficiency | null;
  category: WeaponCategory | null;
}

export function weaponSearchBits(
  weapon: Pick<WeaponRef, "price" | "proficiency" | "category">,
): number {
  const proficiency = (WEAPON_PROFICIENCIES as readonly string[]).indexOf(weapon.proficiency);
  const category = (WEAPON_CATEGORIES as readonly string[]).indexOf(weapon.category);
  const facts = (proficiency < 0 ? 0 : proficiency + 1) | ((category < 0 ? 0 : category + 1) << 2);
  return encodeGearBits(weapon.price, facts);
}

export function weaponProficiency(bits: number): WeaponProficiency | null {
  const code = gearFacts(bits) & 3;
  return code === 0 ? null : (WEAPON_PROFICIENCIES[code - 1] ?? null);
}

export function weaponCategory(bits: number): WeaponCategory | null {
  const code = (gearFacts(bits) >> 2) & 3;
  return code === 0 ? null : (WEAPON_CATEGORIES[code - 1] ?? null);
}

export function weaponFacetMatches(bits: number, facets: WeaponFacets): boolean {
  if (!priceFacetMatches(gearPriceCp(bits), facets)) return false;
  if (facets.proficiency !== null && weaponProficiency(bits) !== facets.proficiency) return false;
  if (facets.category !== null && weaponCategory(bits) !== facets.category) return false;
  return true;
}

export function knownWeaponProficiency(value: string | null): WeaponProficiency | null {
  return value !== null && (WEAPON_PROFICIENCIES as readonly string[]).includes(value)
    ? (value as WeaponProficiency)
    : null;
}

export function knownWeaponCategory(value: string | null): WeaponCategory | null {
  return value !== null && (WEAPON_CATEGORIES as readonly string[]).includes(value)
    ? (value as WeaponCategory)
    : null;
}

export function weaponActive(facets: WeaponFacets): string[] {
  return [
    priceLabel(facets),
    facets.proficiency === null ? null : WEAPON_PROFICIENCY_LABEL[facets.proficiency],
    facets.category === null ? null : WEAPON_CATEGORY_LABEL[facets.category],
  ].filter((part): part is string => part !== null);
}

/* ------------------------------------------------------------------ armor -- */

export const ARMOR_SLOTS = ["armor", "shield"] as const;
export type ArmorSlot = (typeof ARMOR_SLOTS)[number];

export const ARMOR_SLOT_LABEL: Record<ArmorSlot, string> = {
  armor: "Armor",
  shield: "Shield",
};

export const ARMOR_PROFICIENCIES = [
  "lightArmor",
  "mediumArmor",
  "heavyArmor",
  "lightShield",
  "heavyShield",
  "towerShield",
  "other",
] as const;
export type ArmorProficiency = (typeof ARMOR_PROFICIENCIES)[number];

export const ARMOR_PROFICIENCY_LABEL: Record<ArmorProficiency, string> = {
  lightArmor: "Light armor",
  mediumArmor: "Medium armor",
  heavyArmor: "Heavy armor",
  lightShield: "Light shield",
  heavyShield: "Heavy shield",
  towerShield: "Tower shield",
  other: "Other shield",
};

export interface ArmorFacets extends PriceBounds {
  slot: ArmorSlot | null;
  proficiency: ArmorProficiency | null;
}

export function armorSearchBits(armor: Pick<ArmorRef, "price" | "slot" | "proficiency">): number {
  const slot = ARMOR_SLOTS.indexOf(armor.slot) + 1;
  const proficiency =
    armor.proficiency === undefined
      ? 0
      : (ARMOR_PROFICIENCIES as readonly string[]).indexOf(armor.proficiency) + 1;
  return encodeGearBits(armor.price, slot | (proficiency << 2));
}

export function armorSlot(bits: number): ArmorSlot | null {
  const code = gearFacts(bits) & 3;
  return code === 0 ? null : (ARMOR_SLOTS[code - 1] ?? null);
}

export function armorProficiency(bits: number): ArmorProficiency | null {
  const code = (gearFacts(bits) >> 2) & 7;
  return code === 0 ? null : (ARMOR_PROFICIENCIES[code - 1] ?? null);
}

export function armorFacetMatches(bits: number, facets: ArmorFacets): boolean {
  if (!priceFacetMatches(gearPriceCp(bits), facets)) return false;
  if (facets.slot !== null && armorSlot(bits) !== facets.slot) return false;
  if (facets.proficiency !== null && armorProficiency(bits) !== facets.proficiency) return false;
  return true;
}

export function knownArmorSlot(value: string | null): ArmorSlot | null {
  return value !== null && (ARMOR_SLOTS as readonly string[]).includes(value)
    ? (value as ArmorSlot)
    : null;
}

export function knownArmorProficiency(value: string | null): ArmorProficiency | null {
  return value !== null && (ARMOR_PROFICIENCIES as readonly string[]).includes(value)
    ? (value as ArmorProficiency)
    : null;
}

export function armorActive(facets: ArmorFacets): string[] {
  return [
    priceLabel(facets),
    facets.slot === null ? null : ARMOR_SLOT_LABEL[facets.slot],
    facets.proficiency === null ? null : ARMOR_PROFICIENCY_LABEL[facets.proficiency],
  ].filter((part): part is string => part !== null);
}
