/**
 * The compact facts a summon list row shows: printed HP and AC, movement,
 * senses and a few distinguishing special attacks. Derived once at build time
 * from the same monster records the statblocks use, so a row never fetches the
 * bestiary.
 *
 * Every capability comes from a structured field: a speed type, a token in the
 * printed senses line, or the grab rider on an attack line. A missing field
 * proves nothing, so it never sets a capability.
 */

import type { Monster } from "@pf1/schema";

export const SUMMON_CAPABILITIES = [
  "fly",
  "swim",
  "climb",
  "burrow",
  "grab",
  "scent",
  "darkvision",
  "blindsight",
  "tremorsense",
] as const;

export type SummonCapability = (typeof SUMMON_CAPABILITIES)[number];

export const SUMMON_CAPABILITY_LABEL: Record<SummonCapability, string> = {
  fly: "Fly",
  swim: "Swim",
  climb: "Climb",
  burrow: "Burrow",
  grab: "Grab",
  scent: "Scent",
  darkvision: "Darkvision",
  blindsight: "Blindsight",
  tremorsense: "Tremorsense",
};

export interface SummonSummary {
  /** Printed hit points, before any template or feat. */
  hp?: number;
  /** Printed AC, before any template or feat. */
  ac?: number;
  /** Movement parts joined for display, e.g. "10 ft. · fly 80 ft. (average)". */
  speed: string;
  /** Recognized senses only, e.g. ["darkvision 60 ft.", "scent"]. */
  senses: string[];
  /** A few distinguishing special attacks, e.g. ["grab (Large)", "constrict"]. */
  abilities: string[];
  capabilities: SummonCapability[];
}

/** The generated payload: one file for the whole summon helper. */
export interface SummonSummaryFile {
  v: 1;
  summaries: Record<string, SummonSummary>;
}

type MonsterFacts = Pick<
  Monster,
  "hp" | "ac" | "speed" | "senses" | "specialAttacks" | "melee" | "ranged"
>;

/**
 * Split a printed statblock list on its top-level commas. Parentheses hold
 * details with their own commas ("breath weapon (30-ft. cone, 6d6 fire)").
 */
function topLevelTokens(text: string | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      if (current.trim()) out.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

const SPEED_MODES = ["fly", "swim", "climb", "burrow"] as const;
const SPEED_MODE_RE = new RegExp(`^(${SPEED_MODES.join("|")})\\s+\\d+\\s*ft\\.`, "i");

/** Movement parts for display, and the speed-type capabilities they prove. */
function readSpeed(speed: string | undefined): {
  parts: string[];
  capabilities: SummonCapability[];
} {
  const parts: string[] = [];
  const capabilities: SummonCapability[] = [];
  for (const token of topLevelTokens(speed)) {
    parts.push(token);
    const mode = SPEED_MODE_RE.exec(token)?.[1]?.toLowerCase();
    if (mode === "fly" || mode === "swim" || mode === "climb" || mode === "burrow") {
      if (!capabilities.includes(mode)) capabilities.push(mode);
    }
  }
  return { parts, capabilities };
}

const SENSE_EXACT: Record<string, true> = {
  "low-light vision": true,
  scent: true,
  "true seeing": true,
  "see in darkness": true,
  "arcane sight": true,
  "dragon senses": true,
};
const SENSE_PREFIXES = ["darkvision ", "blindsight ", "blindsense ", "tremorsense "] as const;

/** Recognized senses, without the Perception tail or spell-like detections. */
function readSenses(senses: string | undefined): {
  parts: string[];
  capabilities: SummonCapability[];
} {
  const line = senses?.split(";")[0] ?? "";
  const parts: string[] = [];
  const capabilities: SummonCapability[] = [];
  for (const token of topLevelTokens(line)) {
    const lower = token.toLowerCase();
    if (SENSE_EXACT[lower] === true) parts.push(token);
    else if (SENSE_PREFIXES.some((prefix) => lower.startsWith(prefix))) parts.push(token);
    else continue;

    if (lower === "scent") capabilities.push("scent");
    else if (lower.startsWith("darkvision ") || lower === "dragon senses") {
      capabilities.push("darkvision");
    } else if (lower.startsWith("blindsight ")) capabilities.push("blindsight");
    else if (lower.startsWith("tremorsense ")) capabilities.push("tremorsense");
  }
  return { parts, capabilities };
}

/**
 * Ability names worth showing on a list row, in priority order. Each matches a
 * top-level special-attacks token exactly or with a parenthetical detail.
 */
const ABILITY_LABELS = [
  "grab",
  "constrict",
  "pounce",
  "rake",
  "swallow whole",
  "fast swallow",
  "trip",
  "rend",
  "breath weapon",
  "poison",
  "disease",
  "trample",
  "push",
  "pull",
  "bleed",
  "engulf",
  "paralysis",
  "fear",
  "burn",
  "web",
] as const;

/** The ability's row label: grab keeps its size cap, the rest drop their details. */
function abilityLabel(token: string, name: string): string {
  if (name !== "grab") return name;
  const cap = /^grab\s*(\([^)]*\))/i.exec(token)?.[1];
  return cap ? `grab ${cap}` : "grab";
}

const MAX_ABILITIES = 3;

function readAbilities(specialAttacks: string | undefined, grab: boolean): string[] {
  const tokens = topLevelTokens(specialAttacks);
  const out: string[] = [];
  if (grab) {
    const token = tokens.find((t) => {
      const lower = t.toLowerCase();
      return lower === "grab" || lower.startsWith("grab (");
    });
    out.push(token ? abilityLabel(token, "grab") : "grab");
  }
  for (const name of ABILITY_LABELS) {
    if (out.length >= MAX_ABILITIES) break;
    if (name === "grab") continue;
    const token = tokens.find((t) => {
      const lower = t.toLowerCase();
      return lower === name || lower.startsWith(`${name} (`);
    });
    if (token) out.push(abilityLabel(token, name));
  }
  return out;
}

/** Compact, display-ready facts from one monster record. */
export function summonSummaryOf(monster: MonsterFacts): SummonSummary {
  const speed = readSpeed(monster.speed);
  const senses = readSenses(monster.senses);
  const capabilities = [...speed.capabilities];
  for (const capability of senses.capabilities) {
    if (!capabilities.includes(capability)) capabilities.push(capability);
  }
  if (
    topLevelTokens(monster.specialAttacks).some((token) => {
      const lower = token.toLowerCase();
      return lower === "grab" || lower.startsWith("grab (");
    }) ||
    // The grab rider on an attack line ("bite +3 (1d6+2 plus grab)") is a real grab ability.
    [monster.melee, monster.ranged].some((line) => line !== undefined && /\bgrab\b/i.test(line))
  ) {
    capabilities.push("grab");
  }
  return {
    hp: monster.hp,
    ac: monster.ac,
    speed: speed.parts.join(" · "),
    senses: senses.parts,
    abilities: readAbilities(monster.specialAttacks, capabilities.includes("grab")),
    capabilities,
  };
}

/** True when the row records every selected capability; a missing summary answers no. */
export function summonSummaryMatches(
  summary: SummonSummary | undefined,
  active: readonly SummonCapability[],
): boolean {
  if (active.length === 0) return true;
  if (!summary) return false;
  return active.every((capability) => summary.capabilities.includes(capability));
}
