/**
 * Links from the sheet into the companion Reference site's entry pages. The
 * two apps share only the URL contract (`apps/reference`'s `hooks/useHashRoute.ts`
 * and `model/searchUrl.ts`): `#/<collection>/<slug>[?s=<section>&cl=<level>]`
 * and `#/?c=spells&class=<tag>&level=<n>`. The slugs are minted by that app's
 * index generator, so each builder here recomputes the same rule from the
 * vendored RefData and returns null for anything it cannot be sure of
 * (homebrew, entries the pinned data lacks): a missing link beats a guess.
 *
 * Only public entry identifiers and the caster level travel in these URLs,
 * never anything from the character document.
 */
import { CONDITIONS } from "@pf1/engine";
import type { RefData, SourceRef } from "@pf1/schema";

import { isHomebrewId } from "./homebrew.js";
import { referenceHref } from "./referenceSite.js";

type Named = { name: string; sources?: SourceRef[] };

/** `Strength Surge` -> `strength-surge`; the Reference generator's `slug`. */
function referenceSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const MIN_CL = 1;
const MAX_CL = 40;

/** A detail route; `cl` only rides along when it is a usable caster level. */
function detailHash(
  collection: string,
  id: string,
  query: { section?: string; cl?: number } = {},
): string {
  const params: string[] = [];
  if (query.section) params.push(`s=${encodeURIComponent(query.section)}`);
  if (query.cl !== undefined && Number.isFinite(query.cl)) {
    const cl = Math.round(query.cl);
    if (cl >= MIN_CL && cl <= MAX_CL) params.push(`cl=${cl}`);
  }
  const path = `#/${collection}/${encodeURIComponent(id)}`;
  return params.length > 0 ? `${path}?${params.join("&")}` : path;
}

// -- Name-slug collections (spells, feats, weapons, armor, items) -------------

export type SlugCollection = "spells" | "feats" | "weapons" | "armors" | "items";

const slugTables = new WeakMap<object, Map<string, string>>();

/**
 * Foundry id -> URL id for one collection. A name shared by several entries
 * gets its first source id appended to every one of them, exactly like the
 * generator's `readBySlug`. Homebrew never reaches the table, so a homebrew
 * "Power Attack" cannot turn the real one into a collision.
 */
function slugTable(entries: Record<string, Named>): Map<string, string> {
  const cached = slugTables.get(entries);
  if (cached) return cached;
  const vendored = Object.entries(entries).filter(([id]) => !isHomebrewId(id));
  const count = new Map<string, number>();
  for (const [, e] of vendored) {
    const base = referenceSlug(e.name);
    count.set(base, (count.get(base) ?? 0) + 1);
  }
  const table = new Map<string, string>();
  for (const [id, e] of vendored) {
    const base = referenceSlug(e.name);
    if (!base) continue;
    const source = e.sources?.[0]?.id;
    table.set(id, count.get(base)! > 1 && source ? `${base}-${referenceSlug(source)}` : base);
  }
  slugTables.set(entries, table);
  return table;
}

/** The Reference URL id for a vendored entry, or null (homebrew, unknown id). */
export function entrySlug(
  refData: RefData,
  collection: SlugCollection,
  foundryId: string | undefined,
): string | null {
  if (!foundryId) return null;
  return slugTable(refData[collection]).get(foundryId) ?? null;
}

function entryHref(
  refData: RefData,
  collection: SlugCollection,
  foundryId: string | undefined,
  query?: { cl?: number },
): string | null {
  const slug = entrySlug(refData, collection, foundryId);
  return slug === null ? null : referenceHref(detailHash(collection, slug, query));
}

/** The spell's page, opened at the caster's own level so range, duration and damage match the sheet. */
export function spellReferenceHref(
  refData: RefData,
  spellId: string | undefined,
  casterLevel?: number,
): string | null {
  return entryHref(refData, "spells", spellId, { cl: casterLevel });
}

export function featReferenceHref(refData: RefData, featId: string | undefined): string | null {
  return entryHref(refData, "feats", featId);
}

export function weaponReferenceHref(refData: RefData, weaponId: string | undefined): string | null {
  return entryHref(refData, "weapons", weaponId);
}

export function armorReferenceHref(refData: RefData, armorId: string | undefined): string | null {
  return entryHref(refData, "armors", armorId);
}

export function itemReferenceHref(refData: RefData, itemId: string | undefined): string | null {
  return entryHref(refData, "items", itemId);
}

// -- Spell lists --------------------------------------------------------------

/** Same shape the Reference search page accepts for a class tag. */
const CLASS_TAG = /^[A-Za-z0-9_-]{1,60}$/;

const spellClassTags = new WeakMap<object, Set<string>>();

/** Class tags some spell lists, which is all the Reference spell browser offers. */
function listedClassTags(refData: RefData): Set<string> {
  let tags = spellClassTags.get(refData.spells);
  if (!tags) {
    tags = new Set(Object.values(refData.spells).flatMap((s) => Object.keys(s.learnedAt.class)));
    spellClassTags.set(refData.spells, tags);
  }
  return tags;
}

/**
 * The Reference spell browser filtered to one class's list, and to one spell
 * level when given. Null for a class no spell is listed under: the browser
 * would drop the filter and open on every spell.
 */
export function spellListReferenceHref(
  refData: RefData,
  classTag: string,
  level?: number | null,
): string | null {
  if (!CLASS_TAG.test(classTag) || !listedClassTags(refData).has(classTag)) return null;
  const params = ["c=spells", `class=${encodeURIComponent(classTag)}`];
  if (
    level !== undefined &&
    level !== null &&
    Number.isInteger(level) &&
    level >= 0 &&
    level <= 9
  ) {
    params.push(`level=${level}`);
  }
  return referenceHref(`#/?${params.join("&")}`);
}

// -- Conditions ---------------------------------------------------------------

export function conditionReferenceHref(conditionId: string): string | null {
  return Object.hasOwn(CONDITIONS, conditionId)
    ? referenceHref(detailHash("conditions", conditionId))
    : null;
}

// -- Rules --------------------------------------------------------------------

export interface RuleTarget {
  /** Rules page id (a name slug, prefixed with its parent's on a clash). */
  page: string;
  /** `data-section` id of a heading on that page. */
  section?: string;
}

/**
 * The rules text behind a number the sheet explains. Targets are pinned by
 * hand because the rules pages never reach the sheet; a Reference test checks
 * each one still names a real page and section.
 */
export const RULE_TARGETS = {
  armorClass: { page: "armor-class" },
  fortitude: { page: "saving-throws", section: "fortitude" },
  reflex: { page: "saving-throws", section: "reflex" },
  will: { page: "saving-throws", section: "will" },
  initiative: { page: "initiative" },
  combatManeuvers: { page: "special-attacks-combat-maneuvers" },
  concentration: { page: "concentration" },
} as const satisfies Record<string, RuleTarget>;

export type RuleTopic = keyof typeof RULE_TARGETS;

/** Display name of a rule target, for link labels. */
export const RULE_TITLES: Record<RuleTopic, string> = {
  armorClass: "Armor Class",
  fortitude: "Fortitude saves",
  reflex: "Reflex saves",
  will: "Will saves",
  initiative: "Initiative",
  combatManeuvers: "Combat Maneuvers",
  concentration: "Concentration",
};

export const SAVE_RULE: Record<"fort" | "ref" | "will", RuleTopic> = {
  fort: "fortitude",
  ref: "reflex",
  will: "will",
};

export function ruleReferenceHref(topic: RuleTopic): string {
  const { page, section } = RULE_TARGETS[topic] as RuleTarget;
  return referenceHref(detailHash("rules", page, { section }));
}

/**
 * Skill id -> the rules page describing that skill. The five Charisma skills
 * with sub-pages carry the parent's name in their slug; every Knowledge skill
 * shares one page.
 */
export const SKILL_RULE_PAGES: Readonly<Record<string, string>> = {
  acr: "acrobatics",
  apr: "appraise",
  art: "artistry",
  blf: "skill-descriptions-bluff",
  clm: "climb",
  crf: "craft",
  dip: "skill-descriptions-diplomacy",
  dev: "disable-device",
  dis: "skill-descriptions-disguise",
  esc: "escape-artist",
  fly: "fly",
  han: "handle-animal",
  hea: "heal",
  int: "skill-descriptions-intimidate",
  kar: "knowledge",
  kdu: "knowledge",
  ken: "knowledge",
  kge: "knowledge",
  khi: "knowledge",
  klo: "knowledge",
  kna: "knowledge",
  kno: "knowledge",
  kpl: "knowledge",
  kre: "knowledge",
  lin: "linguistics",
  lor: "lore",
  per: "perception",
  prf: "perform",
  pro: "profession",
  rid: "ride",
  sen: "skill-descriptions-sense-motive",
  slt: "sleight-of-hand",
  spl: "spellcraft",
  ste: "stealth",
  sur: "survival",
  swm: "swim",
  umd: "use-magic-device",
};

/** `prf.oratory` and `crf.alchemy` are sub-skills of `prf` and `crf`; they share the parent's page. */
export function skillReferenceHref(skillId: string): string | null {
  const base = skillId.split(".", 1)[0]!;
  const page = Object.hasOwn(SKILL_RULE_PAGES, base) ? SKILL_RULE_PAGES[base] : undefined;
  return page ? referenceHref(detailHash("rules", page)) : null;
}

// -- Class options ------------------------------------------------------------

interface OptionCatalog {
  /** Display label; the generator appends its slug to a name that several catalogs share. */
  label: string;
  /** The RefData collection holding the catalog. */
  key: keyof RefData;
}

/** One row per Reference class-option kind. */
export const OPTION_CATALOGS = {
  "cleric-domain": { label: "Cleric domain", key: "domains" },
  "cleric-subdomain": { label: "Cleric subdomain", key: "subdomains" },
  "druid-domain": { label: "Druid domain", key: "druidDomains" },
  inquisition: { label: "Inquisition", key: "inquisitions" },
  blessing: { label: "Warpriest blessing", key: "blessings" },
  "arcane-school": { label: "Arcane school", key: "wizardSchools" },
  "focused-school": { label: "Focused arcane school", key: "focusedSchools" },
  "sorcerer-bloodline": { label: "Sorcerer bloodline", key: "sorcererBloodlines" },
  "bloodline-mutation": { label: "Bloodline mutation", key: "sorcererBloodlineMutations" },
  "bloodrager-bloodline": { label: "Bloodrager bloodline", key: "bloodragerBloodlines" },
  "oracle-mystery": { label: "Oracle mystery", key: "oracleMysteries" },
  "oracle-curse": { label: "Oracle curse", key: "oracleCurses" },
  "witch-patron": { label: "Witch patron", key: "witchPatrons" },
  "shaman-spirit": { label: "Shaman spirit", key: "shamanSpirits" },
  "medium-spirit": { label: "Legendary spirit", key: "mediumSpirits" },
  "psychic-discipline": { label: "Psychic discipline", key: "psychicDisciplines" },
  "cavalier-order": { label: "Cavalier order", key: "cavalierOrders" },
  "eidolon-subtype": { label: "Eidolon subtype", key: "eidolonSubtypes" },
  "occultist-implement": { label: "Implement school", key: "occultistImplements" },
  "shifter-aspect": { label: "Shifter aspect", key: "shifterAspects" },
  "alchemist-discovery": { label: "Alchemist discovery", key: "alchemistDiscoveries" },
  "arcanist-exploit": { label: "Arcanist exploit", key: "arcanistExploits" },
  "witch-hex": { label: "Witch hex", key: "hexes" },
  "shaman-hex": { label: "Shaman hex", key: "shamanHexes" },
  "investigator-talent": { label: "Investigator talent", key: "investigatorTalents" },
  "wild-talent": { label: "Wild talent", key: "kineticWildTalents" },
  "magus-arcana": { label: "Magus arcana", key: "magusArcana" },
  "bold-stare": { label: "Bold stare", key: "mesmeristBoldStares" },
  "mesmerist-trick": { label: "Mesmerist trick", key: "mesmeristTricks" },
  "ki-power": { label: "Ki power", key: "monkKiPowers" },
  "style-strike": { label: "Style strike", key: "monkStyleStrikes" },
  "ninja-trick": { label: "Ninja trick", key: "ninjaTricks" },
  "phrenic-amplification": { label: "Phrenic amplification", key: "phrenicAmplifications" },
  "rage-power": { label: "Rage power", key: "ragePowers" },
  "rogue-talent": { label: "Rogue talent", key: "rogueTalents" },
  "slayer-talent": { label: "Slayer talent", key: "slayerTalents" },
  "social-talent": { label: "Social talent", key: "vigilanteSocialTalents" },
  "vigilante-talent": { label: "Vigilante talent", key: "vigilanteTalents" },
} as const satisfies Record<string, OptionCatalog>;

export type OptionKind = keyof typeof OPTION_CATALOGS;

interface OptionRow {
  kind: OptionKind;
  name: string;
  /** `optionKey(name)`, so lookups don't redo it per row. */
  key: string;
  /** The page's URL id: name slug, then kind label on a clash, then first source. */
  slug: string;
}

const optionTables = new WeakMap<object, OptionRow[]>();

function optionRows(refData: RefData): OptionRow[] {
  // The domains record is never overlaid by homebrew, so it is a stable key.
  const cached = optionTables.get(refData.domains);
  if (cached) return cached;
  const drafts: { kind: OptionKind; name: string; source: string }[] = [];
  for (const kind of Object.keys(OPTION_CATALOGS) as OptionKind[]) {
    const catalog = refData[OPTION_CATALOGS[kind].key] as Record<string, Named> | undefined;
    for (const doc of Object.values(catalog ?? {})) {
      drafts.push({ kind, name: doc.name, source: doc.sources?.[0]?.id ?? "" });
    }
  }
  const steps = [
    (d: (typeof drafts)[number]) => referenceSlug(d.name),
    (d: (typeof drafts)[number]) =>
      `${referenceSlug(d.name)}-${referenceSlug(OPTION_CATALOGS[d.kind].label)}`,
    (d: (typeof drafts)[number]) =>
      `${referenceSlug(d.name)}-${referenceSlug(OPTION_CATALOGS[d.kind].label)}-${referenceSlug(d.source)}`,
  ];
  const rows: OptionRow[] = [];
  let pending = drafts;
  for (const step of steps) {
    const count = new Map<string, number>();
    for (const d of pending) count.set(step(d), (count.get(step(d)) ?? 0) + 1);
    pending = pending.filter((d) => {
      if (count.get(step(d)) !== 1) return true;
      rows.push({ kind: d.kind, name: d.name, key: optionKey(d.name), slug: step(d) });
      return false;
    });
  }
  // Whatever is still ambiguous has no page the sheet can name.
  optionTables.set(refData.domains, rows);
  return rows;
}

/** The sheet-side feature name without a trailing ability type: `Ward (Su)` -> `ward`. */
function optionKey(name: string): string {
  return name
    .replace(/\s*\((?:Ex|Su|Sp|Ps)\)\s*$/i, "")
    .trim()
    .toLowerCase();
}

/** A resolved page: where it is, and what it is called there. */
export interface ReferenceTarget {
  href: string;
  name: string;
}

/**
 * The class-option page named `name` within `kinds`, or null when no entry
 * matches or several do (two kinds both naming one option are ambiguous
 * without more context than the caller gave).
 */
export function classOptionReference(
  refData: RefData,
  kinds: readonly OptionKind[],
  name: string,
): ReferenceTarget | null {
  const wanted = optionKey(name);
  if (!wanted) return null;
  const hits = optionRows(refData).filter((row) => row.key === wanted && kinds.includes(row.kind));
  if (hits.length !== 1) return null;
  const [hit] = hits;
  return { href: referenceHref(detailHash("class-options", hit!.slug)), name: hit!.name };
}

/**
 * The option kinds a granted feature's `origin.kind` can belong to, for a
 * feature that IS the option (a hex, a rage power).
 */
const ABILITY_ORIGIN_KINDS: Record<string, readonly OptionKind[]> = {
  exploit: ["arcanist-exploit"],
  arcana: ["magus-arcana"],
  hex: ["witch-hex", "shaman-hex"],
  discovery: ["alchemist-discovery"],
  trick: ["ninja-trick", "mesmerist-trick"],
  stare: ["bold-stare"],
  ragePower: ["rage-power"],
  kiPower: ["ki-power"],
  styleStrike: ["style-strike"],
  rogueTalent: ["rogue-talent"],
  investigatorTalent: ["investigator-talent"],
  vigilanteSocialTalent: ["social-talent"],
  vigilanteTalent: ["vigilante-talent"],
  slayerTalent: ["slayer-talent"],
  shifterAspect: ["shifter-aspect"],
  amplification: ["phrenic-amplification"],
  wildTalent: ["wild-talent"],
};

/**
 * Origin kinds whose label names the option a power belongs to (a domain, a
 * bloodline), with the label suffix the engine appends.
 */
const CONTAINER_ORIGIN_KINDS: Record<string, { kinds: readonly OptionKind[]; suffix?: string }> = {
  domain: { kinds: ["cleric-domain", "cleric-subdomain", "druid-domain"] },
  school: { kinds: ["arcane-school", "focused-school"] },
  bloodline: {
    kinds: ["sorcerer-bloodline", "bloodrager-bloodline"],
    suffix: " Bloodline",
  },
  spirit: { kinds: ["shaman-spirit"], suffix: " Spirit" },
  discipline: { kinds: ["psychic-discipline"], suffix: " Discipline" },
  blessing: { kinds: ["blessing"], suffix: " Blessing" },
  inquisition: { kinds: ["inquisition"] },
};

/**
 * `kinds` narrowed to the ones named for the granting class (a hex is a witch
 * hex or a shaman hex), when any are; all of them otherwise.
 */
function forClass(
  kinds: readonly OptionKind[],
  classTag: string | undefined,
): readonly OptionKind[] {
  const own = classTag ? kinds.filter((kind) => kind.startsWith(classTag)) : [];
  return own.length > 0 ? own : kinds;
}

/**
 * Link for a granted class feature that came from a picked option: the
 * option's own page for an ability that is the option, or the page of the
 * domain/bloodline/spirit it belongs to for one of its powers. Base class
 * features have no page and give null.
 */
export function classFeatureReference(
  refData: RefData,
  feature: { name: string; classTag?: string; origin?: { kind: string; label: string } },
): ReferenceTarget | null {
  const origin = feature.origin;
  if (!origin) return null;
  const ability = ABILITY_ORIGIN_KINDS[origin.kind];
  if (ability)
    return classOptionReference(refData, forClass(ability, feature.classTag), feature.name);
  const container = CONTAINER_ORIGIN_KINDS[origin.kind];
  if (container) {
    const label =
      container.suffix && origin.label.endsWith(container.suffix)
        ? origin.label.slice(0, -container.suffix.length)
        : origin.label;
    return classOptionReference(refData, forClass(container.kinds, feature.classTag), label);
  }
  return null;
}
