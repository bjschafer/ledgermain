/**
 * Class options: the choices a class makes from a published list (domains,
 * bloodlines, mysteries, hexes, rage powers, talents, …) as one collection.
 * The generator builds them; the browser imports the types and kind labels.
 *
 * Every entry is a page whose named powers are stamped `data-section`, so a
 * search hit on a power ("Acidic Ray", a revelation, a domain power) opens its
 * paragraph. Powers come from two places. Run-in heads in the description
 * ("<p><strong>Acidic Ray (Sp) (Level 1):</strong>") are stamped where they
 * stand. Options whose powers are linked class features (domains,
 * inquisitions, arcane schools) lost that text when `@UUID` links were
 * resolved at data-build time, so those powers are rendered in from their
 * class-feature entries, unless the prose still states them by name.
 */

import type { ClassFeature, ClassFeatureGrant, SourceRef } from "@pf1/schema";

import { joinDot, slug } from "./format.js";

interface KindInfo {
  label: string;
  plural: string;
  /** Row label linking a variant to the option it modifies. */
  parentLabel?: string;
  /**
   * The option is a list of named powers (a bloodline, a mystery), each a
   * search target. A single ability (a hex, a talent) has no sections.
   */
  powers?: true;
}

const KINDS = {
  "cleric-domain": { label: "Cleric domain", plural: "Cleric domains", powers: true },
  "cleric-subdomain": {
    label: "Cleric subdomain",
    plural: "Cleric subdomains",
    parentLabel: "Subdomain of",
    powers: true,
  },
  "druid-domain": { label: "Druid domain", plural: "Druid domains", powers: true },
  inquisition: { label: "Inquisition", plural: "Inquisitions", powers: true },
  blessing: { label: "Warpriest blessing", plural: "Warpriest blessings", powers: true },
  "arcane-school": { label: "Arcane school", plural: "Arcane schools", powers: true },
  "focused-school": {
    label: "Focused arcane school",
    plural: "Focused arcane schools",
    parentLabel: "Subschool of",
    powers: true,
  },
  "sorcerer-bloodline": {
    label: "Sorcerer bloodline",
    plural: "Sorcerer bloodlines",
    powers: true,
  },
  "bloodline-mutation": {
    label: "Bloodline mutation",
    plural: "Bloodline mutations",
    parentLabel: "Mutation of",
    powers: true,
  },
  "bloodrager-bloodline": {
    label: "Bloodrager bloodline",
    plural: "Bloodrager bloodlines",
    powers: true,
  },
  "oracle-mystery": { label: "Oracle mystery", plural: "Oracle mysteries", powers: true },
  "oracle-curse": { label: "Oracle curse", plural: "Oracle curses" },
  "witch-patron": { label: "Witch patron", plural: "Witch patrons" },
  "shaman-spirit": { label: "Shaman spirit", plural: "Shaman spirits", powers: true },
  "medium-spirit": { label: "Legendary spirit", plural: "Legendary spirits", powers: true },
  "psychic-discipline": {
    label: "Psychic discipline",
    plural: "Psychic disciplines",
    powers: true,
  },
  "cavalier-order": { label: "Cavalier order", plural: "Cavalier orders", powers: true },
  "eidolon-subtype": { label: "Eidolon subtype", plural: "Eidolon subtypes" },
  "occultist-implement": { label: "Implement school", plural: "Implement schools", powers: true },
  "shifter-aspect": { label: "Shifter aspect", plural: "Shifter aspects" },
  "alchemist-discovery": { label: "Alchemist discovery", plural: "Alchemist discoveries" },
  "arcanist-exploit": { label: "Arcanist exploit", plural: "Arcanist exploits" },
  "witch-hex": { label: "Witch hex", plural: "Witch hexes" },
  "shaman-hex": { label: "Shaman hex", plural: "Shaman hexes" },
  "investigator-talent": { label: "Investigator talent", plural: "Investigator talents" },
  "wild-talent": { label: "Wild talent", plural: "Wild talents" },
  "magus-arcana": { label: "Magus arcana", plural: "Magus arcana" },
  "bold-stare": { label: "Bold stare", plural: "Bold stares" },
  "mesmerist-trick": { label: "Mesmerist trick", plural: "Mesmerist tricks" },
  "ki-power": { label: "Ki power", plural: "Ki powers" },
  "style-strike": { label: "Style strike", plural: "Style strikes" },
  "ninja-trick": { label: "Ninja trick", plural: "Ninja tricks" },
  "phrenic-amplification": { label: "Phrenic amplification", plural: "Phrenic amplifications" },
  "rage-power": { label: "Rage power", plural: "Rage powers" },
  "rogue-talent": { label: "Rogue talent", plural: "Rogue talents" },
  "slayer-talent": { label: "Slayer talent", plural: "Slayer talents" },
  "social-talent": { label: "Social talent", plural: "Social talents" },
  "vigilante-talent": { label: "Vigilante talent", plural: "Vigilante talents" },
} satisfies Record<string, KindInfo>;

export type ClassOptionKind = keyof typeof KINDS;

/**
 * Labels never contain ": " or " · ", the separators `optionFacetKind` splits
 * a facet on to read the kind back.
 */
export const KIND_INFO: Record<ClassOptionKind, KindInfo> = KINDS;

/**
 * The classes that can choose each kind. Most kinds belong to one class; a
 * kind is shared where a class feature grants the same list (barbarian and
 * skald rage powers, cavalier and samurai orders, summoner eidolon subtypes).
 * Tags are stable ids from `classes.json`; the UI maps them to printed names.
 */
export const KIND_CLASSES: Record<ClassOptionKind, readonly string[]> = {
  "cleric-domain": ["cleric", "inquisitor"],
  "cleric-subdomain": ["cleric"],
  "druid-domain": ["druid"],
  inquisition: ["inquisitor"],
  blessing: ["warpriest"],
  "arcane-school": ["wizard"],
  "focused-school": ["wizard"],
  "sorcerer-bloodline": ["sorcerer"],
  "bloodline-mutation": ["sorcerer"],
  "bloodrager-bloodline": ["bloodrager"],
  "oracle-mystery": ["oracle"],
  "oracle-curse": ["oracle"],
  "witch-patron": ["witch"],
  "shaman-spirit": ["shaman"],
  "medium-spirit": ["medium"],
  "psychic-discipline": ["psychic"],
  "cavalier-order": ["cavalier", "samurai"],
  "eidolon-subtype": ["summoner", "summonerUnchained"],
  "occultist-implement": ["occultist"],
  "shifter-aspect": ["shifter"],
  "alchemist-discovery": ["alchemist"],
  "arcanist-exploit": ["arcanist"],
  "witch-hex": ["witch"],
  "shaman-hex": ["shaman"],
  "investigator-talent": ["investigator"],
  "wild-talent": ["kineticist"],
  "magus-arcana": ["magus"],
  "bold-stare": ["mesmerist"],
  "mesmerist-trick": ["mesmerist"],
  "ki-power": ["monkUnchained"],
  "style-strike": ["monkUnchained"],
  "ninja-trick": ["ninja"],
  "phrenic-amplification": ["psychic"],
  "rage-power": ["barbarian", "barbarianUnchained", "skald"],
  "rogue-talent": ["rogue", "rogueUnchained"],
  "slayer-talent": ["slayer"],
  "social-talent": ["vigilante"],
  "vigilante-talent": ["vigilante"],
};

/** Cavalier orders only a samurai can take; a samurai may take any other order. */
const SAMURAI_ONLY_ORDERS: Record<string, true> = {
  "order-of-the-eclipse": true,
  "order-of-the-songbird": true,
  "order-of-the-warrior": true,
  ronin: true,
};

/** The classes that can choose this page: its kind's, narrowed for samurai-only orders. */
export function optionClasses(option: Pick<ClassOptionEntry, "id" | "kind">): readonly string[] {
  return option.kind === "cavalier-order" && option.id in SAMURAI_ONLY_ORDERS
    ? ["samurai"]
    : KIND_CLASSES[option.kind];
}

/** A power's recorded class level; a level-0 grant arrives with the option at 1st. */
export function sectionLevel(section: OptionSection): number | undefined {
  return section.level === undefined ? undefined : Math.max(1, section.level);
}

/** A bold head ending `(Level N)`, stamped as a section or not. */
const LEVEL_HEAD = /<strong>([^<]{1,80}?)\s*:?\s*<\/strong>/g;

/**
 * The lowest level any of the option's powers records. Heads left unstamped as
 * sections (Claws, shared by many bloodlines) still count. A page with no
 * recorded power level (a hex, a talent) is unknown rather than 1st.
 */
export function optionMinimumLevel(
  option: Pick<ClassOptionEntry, "sections" | "html">,
): number | undefined {
  let minimum: number | undefined;
  const see = (level: number | undefined) => {
    if (level !== undefined && (minimum === undefined || level < minimum)) minimum = level;
  };
  for (const section of option.sections) see(sectionLevel(section));
  for (const head of option.html.matchAll(LEVEL_HEAD)) {
    const level = LEVEL_SUFFIX.exec(head[1]!)?.[1];
    if (level !== undefined) see(Math.max(1, Number(level)));
  }
  return minimum;
}

export interface OptionLink {
  id: string;
  name: string;
}

export interface OptionSection {
  /** The `data-section` id stamped in its page's `html`. */
  id: string;
  title: string;
  /** Class level the power arrives at, where the source states one; 0 means 1st. */
  level?: number;
  /**
   * A power kept from the parent option. Only the parent's page indexes it,
   * so a search for it returns one row, not one per variant.
   */
  inherited?: true;
}

export interface ClassOptionEntry {
  id: string;
  name: string;
  kind: ClassOptionKind;
  /** Kind label plus qualifiers: `Witch hex · major · Su`. */
  sub: string;
  parents: OptionLink[];
  details: { label: string; value: string }[];
  html: string;
  sections: OptionSection[];
  sources?: SourceRef[];
}

/** One vendored entry, adapted by the generator from whichever catalog it came from. */
export interface OptionDraft {
  kind: ClassOptionKind;
  name: string;
  description: string;
  sources?: SourceRef[];
  /** Powers linked as class features; empty where the description states its own. */
  features: ClassFeatureGrant[];
  parents: OptionDraft[];
  /** Shown after the kind label: tier, category, ability type. */
  qualifiers: string[];
  details: { label: string; value: string }[];
}

const ABILITY_TYPE: Record<string, string> = { ex: "Ex", su: "Su", sp: "Sp" };

/** Where a rendered power block goes: ahead of the spell list a domain ends with. */
const SPELLS_HEAD = /<(?:h[2-4]|p)>\s*(?:<(?:strong|b)>\s*)?(?:Replacement )?Domain Spells/i;
const POWERS_HEADING = /<h[2-4]>[^<]*Powers\s*<\/h[2-4]>/i;
/** "<p><strong>Acidic Ray (Sp) (Level 1):</strong>", colon inside or just after the bold. */
const RUN_IN = /<p>(\s*<strong>([^<]{1,80}?)\s*(:?)\s*<\/strong>\s*(:?))/g;
const LEVEL_SUFFIX = /\s*\(Level (\d+)\)$/;
/** "At 8th level:" heads a power's later step, not a power. */
const LEVEL_STEP = /^At \d+(?:st|nd|rd|th) level$/i;
/** Ability tags and other trailing parentheticals, for comparing a head to the page name. */
const PARENTHETICALS = /(?:\s*\([^)]*\))+$/;

/**
 * Run-in titles found on more pages than this ("Class Skills", "Bonus
 * Spells", "Penalty") label a kind of paragraph, not a power. They stay
 * unstamped so the jump list and search carry only the powers.
 */
const GENERIC_SECTION_PAGES = 3;

/** `1st level`. A level-0 power comes with the option, at 1st. */
export function powerLevelLabel(level: number): string {
  const n = Math.max(1, level);
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix} level`;
}

/** e.g. `Cleric subdomain · Air Domain`. */
export function classOptionFacet(entry: ClassOptionEntry): string {
  return joinDot([entry.sub, ...entry.parents.map((p) => p.name)]);
}

/** e.g. `Sorcerer bloodline: Aberrant · 1st level`. Leads with the kind so the filter reads it back. */
export function optionSectionFacet(entry: ClassOptionEntry, section: OptionSection): string {
  const head = `${KIND_INFO[entry.kind].label}: ${entry.name}`;
  return joinDot([head, section.level === undefined ? null : powerLevelLabel(section.level)]);
}

/** The kind label a page or section row's facet leads with. */
export function optionFacetKind(facet: string): string {
  return facet.split(/: | · /, 1)[0] ?? "";
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A run-in head's title and stated level: `Acidic Ray (Sp) (Level 1):` -> `Acidic Ray (Sp)`, 1. */
function runInTitle(head: string): { title: string; level?: number } {
  const title = head.replace(/\s*:\s*$/, "").trim();
  const level = LEVEL_SUFFIX.exec(title);
  return level ? { title: title.replace(LEVEL_SUFFIX, ""), level: Number(level[1]) } : { title };
}

/**
 * Every class option page, keyed by URL id: the name slug, then the kind on
 * a clash ("Aberrant" is a bloodline, a bloodrager bloodline, and an eidolon
 * subtype), then the first source. Throws on a dangling feature link rather
 * than shipping a page with a power missing.
 */
export function buildClassOptions(
  drafts: OptionDraft[],
  features: Record<string, ClassFeature>,
): Record<string, ClassOptionEntry> {
  const ids = mintIds(drafts);
  const cleaned = drafts.map((d) => d.description.replace(/<p>\s*<\/p>/g, ""));

  const pagesWithTitle = new Map<string, number>();
  drafts.forEach((draft, i) => {
    if (!KIND_INFO[draft.kind].powers) return;
    const titles = new Set<string>();
    for (const m of cleaned[i]!.matchAll(RUN_IN)) {
      if (m[3] || m[4]) titles.add(runInTitle(m[2]!).title.toLowerCase());
    }
    for (const t of titles) pagesWithTitle.set(t, (pagesWithTitle.get(t) ?? 0) + 1);
  });

  const entries: Record<string, ClassOptionEntry> = {};
  drafts.forEach((draft, i) => {
    const id = ids.get(draft)!;
    const used = new Set<string>();
    const claim = (title: string): string => {
      const base = slug(title) || "section";
      let sectionId = base;
      for (let n = 2; used.has(sectionId); n++) sectionId = `${base}-${n}`;
      used.add(sectionId);
      return sectionId;
    };

    const placed = placeFeatures(draft, cleaned[i]!, features, claim);
    const sections = placed.sections;
    const name = draft.name.toLowerCase();
    let html = placed.html;
    if (KIND_INFO[draft.kind].powers) {
      html = html.replace(RUN_IN, (match, runIn: string, head: string, c1, c2) => {
        if (!c1 && !c2) return match;
        const { title, level } = runInTitle(head);
        const key = title.toLowerCase();
        const bare = key.replace(PARENTHETICALS, "");
        if (bare === name || bare.startsWith(`${name} `) || LEVEL_STEP.test(title)) return match;
        if ((pagesWithTitle.get(key) ?? 0) > GENERIC_SECTION_PAGES) return match;
        const sectionId = claim(title);
        sections.push({ id: sectionId, title, ...(level === undefined ? {} : { level }) });
        return `<p data-section="${sectionId}">${runIn}`;
      });
    }
    // Document order, for the jump list.
    const at = (s: OptionSection) => html.indexOf(`data-section="${s.id}"`);
    sections.sort((a, b) => at(a) - at(b));

    entries[id] = {
      id,
      name: draft.name,
      kind: draft.kind,
      sub: joinDot([KIND_INFO[draft.kind].label, ...draft.qualifiers]),
      parents: draft.parents.map((p) => ({ id: ids.get(p)!, name: p.name })),
      details: draft.details,
      html,
      sections,
      ...(draft.sources ? { sources: draft.sources } : {}),
    };
  });
  return entries;
}

function mintIds(drafts: OptionDraft[]): Map<OptionDraft, string> {
  const steps = [
    (d: OptionDraft) => slug(d.name),
    (d: OptionDraft) => `${slug(d.name)}-${slug(KIND_INFO[d.kind].label)}`,
    (d: OptionDraft) =>
      `${slug(d.name)}-${slug(KIND_INFO[d.kind].label)}-${slug(d.sources?.[0]?.id ?? "")}`,
  ];
  const ids = new Map<OptionDraft, string>();
  let pending = drafts;
  for (const step of steps) {
    const count = new Map<string, number>();
    for (const d of pending) count.set(step(d), (count.get(step(d)) ?? 0) + 1);
    pending = pending.filter((d) => {
      if (count.get(step(d)) !== 1) return true;
      ids.set(d, step(d));
      return false;
    });
  }
  if (pending.length > 0) {
    throw new Error(`[classOptions] no unique URL id for "${pending[0]!.name}"`);
  }
  return ids;
}

/**
 * Stamp or render each linked class-feature power. Prose that still states
 * the power ("<p>Cavesight (Sp): …") is stamped in place; the rest are
 * rendered from their feature entries ahead of any spell list.
 */
function placeFeatures(
  draft: OptionDraft,
  description: string,
  features: Record<string, ClassFeature>,
  claim: (title: string) => string,
): { html: string; sections: OptionSection[] } {
  const sections: OptionSection[] = [];
  const blocks: string[] = [];
  let html = description;

  const grants = [...draft.features].sort((a, b) => a.level - b.level);
  for (const grant of grants) {
    const feature = features[grant.featureId];
    if (!feature) {
      throw new Error(`[classOptions] ${draft.name}: no class feature ${grant.featureId}`);
    }
    // Foundry suffixes some names with their owner ("Strength Surge (Domain Power)").
    const title = feature.name.replace(/\s*\((?:Domain Power|CLE|Cleric)\)$/, "");
    const id = claim(title);
    const from = draft.parents.find((p) => p.features.some((f) => f.featureId === grant.featureId));
    sections.push({
      id,
      title,
      level: grant.level,
      ...(from ? { inherited: true as const } : {}),
    });

    const stated = new RegExp(`<p>(\\s*(?:<strong>)?\\s*${escapeRegExp(title)}\\s*[(:])`, "i");
    if (stated.test(html)) {
      html = html.replace(stated, `<p data-section="${id}">$1`);
      continue;
    }
    const type = feature.abilityType ? ABILITY_TYPE[feature.abilityType] : undefined;
    const meta = joinDot([powerLevelLabel(grant.level), from ? `from the ${from.name}` : null]);
    blocks.push(
      `<section class="option-power" data-section="${id}">` +
        `<h4>${escapeHtml(title)}${type ? ` (${type})` : ""}</h4>` +
        `<p class="option-power-meta">${escapeHtml(meta)}</p>` +
        (feature.description ?? "") +
        `</section>`,
    );
  }

  if (blocks.length > 0) {
    if (!POWERS_HEADING.test(html)) blocks.unshift("<h3>Powers</h3>");
    const at = html.search(SPELLS_HEAD);
    const block = blocks.join("");
    html = at < 0 ? html + block : html.slice(0, at) + block + html.slice(at);
  }
  return { html, sections };
}
