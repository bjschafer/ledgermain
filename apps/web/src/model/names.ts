/**
 * Display labels for the Foundry abbreviations the engine/data use. Pure data;
 * no framework deps so it can be unit-tested and reused anywhere.
 */
import { EFFECT_IMMUNITY_LABELS, normalizeQualifier, qualifierLabel } from "@pf1/engine";
import type { AbilityId, SkillId } from "@pf1/schema";

export const ABILITY_NAMES: Record<AbilityId, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

export const ABILITY_ABBR: Record<AbilityId, string> = {
  str: "STR",
  dex: "DEX",
  con: "CON",
  int: "INT",
  wis: "WIS",
  cha: "CHA",
};

export const SAVE_NAMES: Record<"fort" | "ref" | "will", string> = {
  fort: "Fortitude",
  ref: "Reflex",
  will: "Will",
};

/** Short save labels, for the seals and strips where the full name doesn't fit. */
export const SAVE_ABBR: Record<"fort" | "ref" | "will", string> = {
  fort: "Fort",
  ref: "Ref",
  will: "Will",
};

/** Skill id -> display name (mirrors the comments in engine/src/tables.ts). */
export const SKILL_NAMES: Record<SkillId, string> = {
  acr: "Acrobatics",
  apr: "Appraise",
  art: "Artistry",
  blf: "Bluff",
  clm: "Climb",
  crf: "Craft",
  dip: "Diplomacy",
  dev: "Disable Device",
  dis: "Disguise",
  esc: "Escape Artist",
  fly: "Fly",
  han: "Handle Animal",
  hea: "Heal",
  int: "Intimidate",
  kar: "Knowledge (arcana)",
  kdu: "Knowledge (dungeoneering)",
  ken: "Knowledge (engineering)",
  kge: "Knowledge (geography)",
  khi: "Knowledge (history)",
  klo: "Knowledge (local)",
  kna: "Knowledge (nature)",
  kno: "Knowledge (nobility)",
  kpl: "Knowledge (planes)",
  kre: "Knowledge (religion)",
  lin: "Linguistics",
  lor: "Lore",
  per: "Perception",
  prf: "Perform",
  pro: "Profession",
  rid: "Ride",
  sen: "Sense Motive",
  slt: "Sleight of Hand",
  spl: "Spellcraft",
  ste: "Stealth",
  sur: "Survival",
  swm: "Swim",
  umd: "Use Magic Device",
};

/**
 * Turn a user-entered label into a stable slug for a parameterized skill id
 * (e.g. "Alchemy" -> "alchemy", "Basket Weaving!" -> "basket-weaving").
 * Lowercase, non-alphanumeric runs collapse to a single "-", leading/trailing
 * "-" trimmed. Returns "" for a label with no alphanumeric content.
 */
export function slugifySkillLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Reverse of {@link slugifySkillLabel} for display: "basket-weaving" -> "Basket Weaving". */
function humanizeSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Skill id -> display name. A parameterized instance id ("crf.alchemy") has
 * no separate stored label — see engine's `PARAMETERIZED_SKILL_PREFIXES` doc
 * comment for why: the slug IS the label, humanized back for display
 * ("Craft (Alchemy)"). This keeps id and label a single source of truth (no
 * stale label if the underlying id is ever inspected/edited directly) at the
 * cost of a rename changing the id — acceptable since renaming a subskill
 * instance is rare and goes through `model/doc.ts`'s `renameSkillInstance`,
 * which moves the ranks to the new id atomically.
 */
export function skillName(id: SkillId): string {
  const dot = id.indexOf(".");
  if (dot === -1) return SKILL_NAMES[id] ?? id;
  const base = id.slice(0, dot);
  const slug = id.slice(dot + 1);
  const baseName = SKILL_NAMES[base] ?? base;
  const label = humanizeSlug(slug);
  return label ? `${baseName} (${label})` : baseName;
}

/** Alignment code -> full display label. */
export const ALIGNMENT_LABELS: Record<string, string> = {
  LG: "Lawful Good",
  NG: "Neutral Good",
  CG: "Chaotic Good",
  LN: "Lawful Neutral",
  N: "Neutral",
  CN: "Chaotic Neutral",
  LE: "Lawful Evil",
  NE: "Neutral Evil",
  CE: "Chaotic Evil",
};

const ALIGNMENT_NAME_TO_CODE: Map<string, string> = new Map(
  Object.entries(ALIGNMENT_LABELS).map(([code, label]) => [label.toLowerCase(), code]),
);
const ALIGNMENT_CODES = new Set(Object.keys(ALIGNMENT_LABELS));

/**
 * Normalize free-text alignment ("Chaotic Evil", "ce", "CE") to the two-letter
 * code the builder's Alignment dropdown expects (case-insensitive on both the
 * code and the full label). Returns undefined when unrecognized — callers
 * decide whether to still store the raw text (the schema allows any string).
 */
export function normalizeAlignmentCode(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  if (ALIGNMENT_CODES.has(upper)) return upper;
  return ALIGNMENT_NAME_TO_CODE.get(trimmed.toLowerCase());
}

/**
 * Human labels for the engine's flat (non-prefixed) `Change`/`ContextNote`
 * targets — `APPLIED_TARGETS` in `packages/engine/src/targets.ts` is the
 * canonical applied vocabulary, and `UNAPPLIED_TARGET_LABELS` there names the
 * common unapplied ones. Covers both targets `compute()` consumes and ones it
 * doesn't — a raw buff/gear row can show either.
 */
const CHANGE_TARGET_LABELS: Record<string, string> = {
  // saves
  fort: "Fortitude",
  ref: "Reflex",
  will: "Will",
  allSavingThrows: "all saving throws",
  // AC
  ac: "AC",
  aac: "AC (armor)",
  sac: "AC (shield)",
  nac: "AC (natural)",
  // combat maneuver
  cmb: "CMB",
  cmd: "CMD",
  // initiative / hp / skills
  init: "Initiative",
  hp: "HP",
  skills: "all skills",
  // attack + damage
  attack: "attack rolls",
  mattack: "melee attack rolls",
  rattack: "ranged attack rolls",
  // Thrown weapon attack rolls (PF1/Foundry vocabulary) — NOT touch attacks.
  // PF1 has no separate touch-attack change target; an ordinary melee/ranged
  // attack roll compared against touch AC already uses mattack/rattack.
  tattack: "thrown weapon attack rolls",
  nattack: "natural attack rolls",
  damage: "damage",
  wdamage: "weapon damage",
  mwdamage: "melee weapon damage",
  rwdamage: "ranged weapon damage",
  twdamage: "thrown weapon damage",
  ndamage: "natural attack damage",
  critConfirm: "crit confirmation rolls",
  // misc
  concentration: "concentration checks",
  weaponTraining: "weapon training bonus",
  "concentration.defensive": "concentration checks to cast defensively or grappled",
  cl: "caster level",
  reach: "reach",
  allChecks: "all ability checks",
  // movement
  landSpeed: "land speed",
  flySpeed: "fly speed",
  swimSpeed: "swim speed",
  climbSpeed: "climb speed",
  burrowSpeed: "burrow speed",
  // size / armor interactions
  size: "size",
  mDexA: "max Dex bonus (armor)",
  acpA: "armor check penalty",
  // feats / skill ranks
  bonusFeats: "bonus feats",
  bonusSkillRanks: "bonus skill ranks",
  // defenses
  spellResist: "spell resistance",
  dr: "damage reduction",
  // per-ability checks/skills/penalties
  strChecks: "Str-based ability checks",
  dexChecks: "Dex-based ability checks",
  conChecks: "Con-based ability checks",
  intChecks: "Int-based ability checks",
  wisChecks: "Wis-based ability checks",
  chaChecks: "Cha-based ability checks",
  strSkills: "Str-based skill checks",
  dexSkills: "Dex-based skill checks",
  conSkills: "Con-based skill checks",
  intSkills: "Int-based skill checks",
  wisSkills: "Wis-based skill checks",
  chaSkills: "Cha-based skill checks",
  strPen: "Strength penalties",
  dexPen: "Dexterity penalties",
  conPen: "Constitution penalties",
  intPen: "Intelligence penalties",
  wisPen: "Wisdom penalties",
  chaPen: "Charisma penalties",
  // carrying capacity
  carryStr: "carrying capacity",
  carryMult: "carrying capacity",
  // senses (computeSenses) — `sensell`/`sensesid`/`sensesi`/`sensetele` are this
  // engine's own targets (three boolean sense flags plus telepathy, which
  // Foundry's actor model doesn't track at all); see engine `senses.ts`.
  sensedv: "darkvision",
  sensell: "low-light vision",
  sensesid: "see in darkness",
  sensebs: "blindsight",
  sensebse: "blindsense",
  sensets: "tremorsense",
  sensesc: "scent",
  sensels: "lifesense",
  sensesi: "see invisibility",
  sensetr: "true seeing",
  senseths: "thoughtsense",
  sensetele: "telepathy",
};

/** "fire" -> "Fire". Leaves an already-capitalized or empty string alone. */
export function capitalizeFirst(s: string): string {
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s;
}

/** "blades-light" -> "Blades Light" (a `WEAPON_GROUPS` slug). */
function weaponGroupLabel(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Human label for any raw `Change`/`ContextNote` target string, e.g.
 * "tattack" -> "thrown weapon attack rolls", "skill.per" -> "Perception",
 * "eres.fire" -> "fire resistance", "dr.coldIron" -> "DR (bypassed by cold iron)".
 * Falls back to the raw target string for anything not recognized, so an
 * unmapped target still renders (just not humanized) rather than disappearing.
 */
export function changeTargetLabel(target: string): string {
  const direct = CHANGE_TARGET_LABELS[target];
  if (direct) return direct;

  const abilityId = target as AbilityId;
  if (ABILITY_NAMES[abilityId]) return ABILITY_NAMES[abilityId];

  if (target.startsWith("skill.")) return skillName(target.slice("skill.".length) as SkillId);
  if (target.startsWith("attack.weapon.")) {
    return `${weaponGroupLabel(target.slice("attack.weapon.".length))} weapon attack rolls`;
  }
  if (target.startsWith("damage.weapon.")) {
    return `${weaponGroupLabel(target.slice("damage.weapon.".length))} weapon damage`;
  }
  if (target.startsWith("dr.")) {
    return `DR (bypassed by ${qualifierLabel(normalizeQualifier(target.slice(3)))})`;
  }
  if (target.startsWith("eres.")) {
    return `${qualifierLabel(normalizeQualifier(target.slice(5)))} resistance`;
  }
  if (target.startsWith("imm.")) {
    return `${qualifierLabel(normalizeQualifier(target.slice(4)))} immunity`;
  }
  if (target.startsWith("immEffect.")) {
    const effect = target.slice("immEffect.".length);
    return `${EFFECT_IMMUNITY_LABELS[effect] ?? effect} immunity`;
  }

  return target;
}

/** Format a signed modifier, e.g. 3 -> "+3", -1 -> "-1", 0 -> "+0". */
export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Format a full-attack sequence, e.g. [11, 6] -> "+11/+6". Falls back to a
 * single signed total when there's no iterative sequence (BAB < 6).
 */
export function signedSequence(total: number, iteratives?: number[]): string {
  if (!iteratives || iteratives.length < 2) return signed(total);
  return iteratives.map(signed).join("/");
}

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11 -> "11th", ... */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}
