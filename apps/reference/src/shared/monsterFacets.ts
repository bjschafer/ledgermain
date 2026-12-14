/**
 * The monster collection's filterable facts, derived once at build time and
 * packed into one integer on the index row. Challenge rating is printed text
 * ("1/3", "30"), so it is compared in twenty-fourths and stored as an ordinal
 * into the printed scale; mythic rank is a separate printed number and never
 * enters here.
 *
 * Environments are printed as compound phrases ("temperate forests or plains"),
 * so each is read as the terrain words it names. "Any" is a term of its own,
 * which keeps a statblock that says "any" distinct from one with no
 * environment recorded.
 */

import type { Monster } from "@pf1/schema";

export const CREATURE_TYPES = [
  "aberration",
  "animal",
  "construct",
  "dragon",
  "fey",
  "humanoid",
  "magical beast",
  "monstrous humanoid",
  "ooze",
  "outsider",
  "plant",
  "undead",
  "vermin",
] as const;
export type CreatureType = (typeof CREATURE_TYPES)[number];

export const MONSTER_SIZES = [
  "Fine",
  "Diminutive",
  "Tiny",
  "Small",
  "Medium",
  "Large",
  "Huge",
  "Gargantuan",
  "Colossal",
] as const;
export type MonsterSize = (typeof MONSTER_SIZES)[number];

/** Terrain terms the printed environment strings are read for, in bit order. */
export const ENVIRONMENT_LABELS = {
  any: "Anywhere",
  desert: "Deserts",
  forest: "Forests",
  hills: "Hills",
  jungle: "Jungles",
  mountains: "Mountains",
  plains: "Plains",
  swamp: "Swamps or marshes",
  underground: "Underground",
  urban: "Urban areas",
  water: "Oceans and rivers",
  ruins: "Ruins",
} as const;
export type EnvironmentTerm = keyof typeof ENVIRONMENT_LABELS;
export const ENVIRONMENT_TERMS = Object.keys(ENVIRONMENT_LABELS) as EnvironmentTerm[];

export interface MonsterFacets {
  /** CR as typed, or `null` for an open bound. */
  crMin: string | null;
  crMax: string | null;
  type: CreatureType | null;
  size: MonsterSize | null;
  environment: EnvironmentTerm | null;
}

/** Printed CR text this module reads; fractions are the rulebook's way of saying under 1. */
const CR_TEXT = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?$/;

/** CR in twenty-fourths, which holds every printed fraction (1/8 … 1/2) exactly. */
const CR_UNITS = 24;

/** Every challenge rating Pathfinder prints, low to high; the index stores an ordinal into this. */
export const CR_CHOICES = [
  "1/8",
  "1/6",
  "1/4",
  "1/3",
  "1/2",
  ...Array.from({ length: 30 }, (_, i) => String(i + 1)),
] as const;
const CR_UNIT_VALUES = CR_CHOICES.map((text) => crUnitsOf(text)!);

export function parseCr(text: string): number | null {
  const match = CR_TEXT.exec(text.trim());
  if (match === null) return null;
  const denominator = match[2] === undefined ? 1 : Number(match[2]);
  if (denominator === 0) return null;
  return Number(match[1]) / denominator;
}

/** The printed CR `text` names ("0.5" and "1/2" alike), or `null` off the printed scale. */
export function crChoice(text: string): string | null {
  const index = CR_UNIT_VALUES.indexOf(crUnitsOf(text) ?? -1);
  return index < 0 ? null : CR_CHOICES[index]!;
}

function crUnitsOf(text: string): number | null {
  const cr = parseCr(text);
  return cr === null ? null : Math.round(cr * CR_UNITS);
}

export function knownCreatureType(value: string | null): CreatureType | null {
  return value !== null && (CREATURE_TYPES as readonly string[]).includes(value)
    ? (value as CreatureType)
    : null;
}

export function knownSize(value: string | null): MonsterSize | null {
  const wanted = value?.toLowerCase();
  return MONSTER_SIZES.find((size) => size.toLowerCase() === wanted) ?? null;
}

export function knownEnvironment(value: string | null): EnvironmentTerm | null {
  return value !== null && Object.hasOwn(ENVIRONMENT_LABELS, value)
    ? (value as EnvironmentTerm)
    : null;
}

export function creatureTypeLabel(type: CreatureType): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/** The terrain words each term answers to. */
const ENVIRONMENT_WORDS: Record<string, EnvironmentTerm> = Object.create(null);
function words(term: EnvironmentTerm, ...list: string[]): void {
  for (const word of list) ENVIRONMENT_WORDS[word] = term;
}
/** Words that qualify a terrain without naming one: "any cold or temperate forests". */
const CLIMATE_WORDS: Record<string, true> = {
  temperate: true,
  cold: true,
  warm: true,
  hot: true,
  tropical: true,
  or: true,
  and: true,
};
words("desert", "desert", "deserts", "dune", "dunes", "badland", "badlands");
words("desert", "wasteland", "wastelands", "sand", "sands");
words("forest", "forest", "forests", "woodland", "woodlands", "woods");
words("hills", "hill", "hills", "foothill", "foothills");
words("jungle", "jungle", "jungles", "rainforest", "rainforests");
words("mountains", "mountain", "mountains", "peak", "peaks", "ridge", "ridges");
words("mountains", "volcano", "volcanoes", "volcanic");
words("plains", "plain", "plains", "grassland", "grasslands", "prairie", "prairies");
words("plains", "savanna", "savannas", "steppe", "steppes", "tundra", "tundras");
words("swamp", "swamp", "swamps", "marsh", "marshes", "bog", "bogs", "fen", "fens");
words("swamp", "mire", "mires", "wetland", "wetlands", "moor", "moors", "bayou", "bayous");
words("underground", "underground", "subterranean", "cave", "caves", "cavern", "caverns");
words("underground", "tunnel", "tunnels", "underdark", "darklands", "sewer", "sewers");
words("urban", "urban", "city", "cities", "town", "towns", "village", "villages");
words("urban", "settlement", "settlements", "street", "streets", "metropolis");
words("water", "water", "waters", "aquatic", "ocean", "oceans", "sea", "seas");
words("water", "lake", "lakes", "river", "rivers", "stream", "streams", "bay", "bays");
words("water", "coast", "coasts", "coastal", "coastline", "coastlines", "shore", "shores");
words("water", "shoreline", "shorelines", "pond", "ponds", "freshwater", "saltwater");
words("water", "underwater", "gulf", "gulfs", "trench", "trenches", "island", "islands");
words("water", "isle", "isles", "reef", "reefs", "waterfall", "waterfalls");
words("ruins", "ruin", "ruins", "graveyard", "graveyards", "tomb", "tombs", "crypt", "crypts");
words("ruins", "necropolis");

/**
 * The printed words that can name terrain. A parenthetical is a place name or
 * an exception ("Plane of Water", "except water") unless it opens with
 * "usually", and "non-" negates the word after it.
 */
function terrainTokens(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z]+|[()]/g) ?? [];
  const kept: string[] = [];
  let depth = 0;
  let skipping = false;
  for (let i = 0; i < raw.length; i++) {
    const token = raw[i]!;
    if (token === "(") {
      if (depth === 0) {
        skipping = raw[i + 1] !== "usually";
        kept.push("(");
      }
      depth++;
    } else if (token === ")") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) skipping = false;
    } else if (token === "non") {
      i++;
    } else if (!skipping) {
      kept.push(token);
    }
  }
  return kept;
}

/**
 * "Any" means anywhere only when no terrain follows it: "any (the Abyss)" and
 * "any land" qualify, but "any underground" or "any cold forests" is a terrain
 * in every climate.
 */
function environmentBits(text: string | undefined): number {
  if (text === undefined || text === "") return 0;
  const tokens = terrainTokens(text);
  let bits = 0;
  tokens.forEach((word, i) => {
    if (word === "any") {
      let next = i + 1;
      while (next < tokens.length && Object.hasOwn(CLIMATE_WORDS, tokens[next]!)) next++;
      const named = tokens[next];
      if (named === undefined || ENVIRONMENT_WORDS[named] === undefined) bits |= 1;
      return;
    }
    const term = ENVIRONMENT_WORDS[word];
    if (term !== undefined) bits |= 1 << ENVIRONMENT_TERMS.indexOf(term);
  });
  return bits;
}

const TYPE_SHIFT = 6;
const SIZE_SHIFT = 10;
const ENV_SHIFT = 14;
const CR_CODE_MASK = 0x3f;

function crCode(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed === "-") return 0;
  const cr = parseCr(trimmed);
  if (cr === null) throw new Error(`CR "${text}" is not a printed challenge rating`);
  const index = CR_UNIT_VALUES.indexOf(Math.round(cr * CR_UNITS));
  if (index < 0) throw new Error(`CR "${text}" is not a standard challenge rating`);
  return index + 1;
}

/** One integer per monster row: CR, type, size and terrain terms, each with a zero code for unknown. */
export function monsterSearchBits(
  monster: Pick<Monster, "cr" | "creatureType" | "size" | "environment">,
): number {
  const cr = crCode(monster.cr);
  const type = knownCreatureType(monster.creatureType ?? null);
  const typeCode = type === null ? 0 : CREATURE_TYPES.indexOf(type) + 1;
  const size = knownSize(monster.size ?? null);
  const sizeCode = size === null ? 0 : MONSTER_SIZES.indexOf(size) + 1;
  return (
    cr |
    (typeCode << TYPE_SHIFT) |
    (sizeCode << SIZE_SHIFT) |
    (environmentBits(monster.environment) << ENV_SHIFT)
  );
}

export function monsterCrUnits(bits: number): number | null {
  const code = bits & CR_CODE_MASK;
  return code === 0 ? null : (CR_UNIT_VALUES[code - 1] ?? null);
}

export function monsterCreatureType(bits: number): CreatureType | null {
  const code = (bits >> TYPE_SHIFT) & 0xf;
  return code === 0 ? null : (CREATURE_TYPES[code - 1] ?? null);
}

export function monsterSize(bits: number): MonsterSize | null {
  const code = (bits >> SIZE_SHIFT) & 0xf;
  return code === 0 ? null : (MONSTER_SIZES[code - 1] ?? null);
}

export function monsterEnvironmentTerms(bits: number): EnvironmentTerm[] {
  return ENVIRONMENT_TERMS.filter(
    (term) => (bits >> ENV_SHIFT) & (1 << ENVIRONMENT_TERMS.indexOf(term)),
  );
}

/** True when the row records enough to answer the selected facts; unknown never matches. */
export function monsterFacetMatches(bits: number, facets: MonsterFacets): boolean {
  const { crMin, crMax, type, size, environment } = facets;
  if (crMin !== null || crMax !== null) {
    const cr = monsterCrUnits(bits);
    if (cr === null) return false;
    const min = crMin === null ? null : crUnitsOf(crMin);
    const max = crMax === null ? null : crUnitsOf(crMax);
    if ((crMin !== null && min === null) || (crMax !== null && max === null)) return false;
    if (min !== null && max !== null && min > max) return false;
    if (min !== null && cr < min) return false;
    if (max !== null && cr > max) return false;
  }
  if (type !== null && monsterCreatureType(bits) !== type) return false;
  if (size !== null && monsterSize(bits) !== size) return false;
  if (environment !== null) {
    const term = ENVIRONMENT_TERMS.indexOf(environment);
    if (((bits >> ENV_SHIFT) & (1 << term)) === 0) return false;
  }
  return true;
}

/** The CR bounds as one short label, e.g. `CR 5`, `CR 4 to 6`, `CR 5 and up`. */
export function monsterCrLabel({ crMin, crMax }: MonsterFacets): string | null {
  if (crMin === null && crMax === null) return null;
  if (crMin !== null && crMax !== null) {
    const min = crUnitsOf(crMin);
    const max = crUnitsOf(crMax);
    return min !== null && max !== null && min === max ? `CR ${crMin}` : `CR ${crMin} to ${crMax}`;
  }
  return crMin !== null ? `CR ${crMin} and up` : `CR up to ${crMax}`;
}

/** What the CR inputs cannot answer, when they cannot. */
export interface CrRangeProblem {
  kind: "inverted";
  message: string;
}

export function monsterCrProblem(facets: MonsterFacets): CrRangeProblem | null {
  if (facets.crMin === null || facets.crMax === null) return null;
  const min = crUnitsOf(facets.crMin);
  const max = crUnitsOf(facets.crMax);
  if (min === null || max === null || min <= max) return null;
  return {
    kind: "inverted",
    message: "The minimum challenge rating is above the maximum, so no monsters match.",
  };
}

/** The short labels describing every active monster filter, in control order. */
export function monsterActive(facets: MonsterFacets): string[] {
  return [
    ...(monsterCrLabel(facets) === null ? [] : [monsterCrLabel(facets)!]),
    ...(facets.type === null ? [] : [creatureTypeLabel(facets.type)]),
    ...(facets.size === null ? [] : [facets.size]),
    ...(facets.environment === null ? [] : [ENVIRONMENT_LABELS[facets.environment]]),
  ];
}
