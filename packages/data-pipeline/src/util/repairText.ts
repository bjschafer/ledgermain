/**
 * Repairs text the upstream sources carry damaged. Most of it comes from PDFs
 * whose `fi`/`fl`/`ffi` ligatures were extracted as "f" plus a gap ("conf
 * irmation", "a dwarf 's level") or as "?" ("modi?er"); the rest broke at a
 * line-end hyphen ("Two- Weapon Fighting") or is a one-off misreading.
 */

/**
 * Word openings that only occur in front of a split ligature. The ones that
 * double as an abbreviation (Ref, def, prof) name the continuation they need.
 */
const LIGATURE_SPLIT_RE =
  /(?<![\p{L}\d'’-])(aff|baff|conf|deif|def(?=\s+(?:initely|lect))|diff|fulf|indef|inf|modif|overf|pathf|prof(?=\s+icien)|ref(?=\s+(?:lect|lex))|shuff|signif|specif|suff|tief|wildf)\s+(?!(?:if|in|into|is|it|its)\b)(?=[il])/giu;

/** "benef its" is the one fragment whose remainder is itself a common word. */
const BENEFIT_SPLIT_RE = /\b(benef)\s+(?=its?\b)/gi;

/** A lone lowercase "f" opening a word; "F" is Fahrenheit. */
const LONE_F_SPLIT_RE = /(?<![\p{L}\d'’-])f\s+(?!(?:if|in|into|is|it|its)\b)(?=[il][a-z])/gu;

/** The same gap after a word-final "f", before a possessive or a closing parenthesis. */
const TRAILING_F_GAP_RE = /(?<=[a-z]f)\s+(?=['’‘]s\b|\))/g;

/**
 * Damage no pattern can tell from real prose, each read in its source sentence.
 * Keys start and end on a word character: they are matched on word boundaries.
 */
const PHRASES: Readonly<Record<string, string>> = {
  "G old items": "Gold items",
  "Half ling": "Halfling",
  "Sif kesh": "Sifkesh",
  "a ffecting": "affecting",
  "abil ity": "ability",
  "brief ly": "briefly",
  "half ling": "halfling",
  "half lings": "halflings",
  "kil ed": "killed",
  "leaf less": "leafless",
  "off icers": "officers",
  "self ishness": "selfishness",
  "self less": "selfless",

  "Blind- Fight": "Blind-Fight",
  "Dexterity- based": "Dexterity-based",
  "High- Tech": "High-Tech",
  "Nar- Voth": "Nar-Voth",
  "Non- Asmodeus": "Non-Asmodeus",
  "Off- Guard": "Off-Guard",
  "Pao- Lung": "Pao-Lung",
  "Sahir- Afiyun": "Sahir-Afiyun",
  "Self- Sufficient": "Self-Sufficient",
  "Tar- Baphon": "Tar-Baphon",
  "Two- Weapon": "Two-Weapon",
  "Zon- Kuthon": "Zon-Kuthon",
  "foot- radius": "foot-radius",
  "half- Ulfen": "half-Ulfen",
  "language- dependant": "language-dependant",
  "low- level": "low-level",
  "madness- inducing": "madness-inducing",
  "near- nakedness": "near-nakedness",
  "one- handed": "one-handed",
  "pull- ring": "pull-ring",
  "target- based": "target-based",
  "turned- innkeeper": "turned-innkeeper",
  "your- targets": "your-targets",

  "aidede- camp": "aide-de-camp",
  "downand- dirty": "down-and-dirty",
  "erdo- wells": "er-do-wells",
  "rankand- file": "rank-and-file",

  "Path?nder": "Pathfinder",
  "bene?t": "benefit",
  "bene?ts": "benefits",
  "con?dence": "confidence",
  "con?rmed": "confirmed",
  "con?rms": "confirms",
  "e?ective": "effective",
  "modi?er": "modifier",
  "pro?cient": "proficient",
  "tie?ing": "tiefling",

  // Ranger (Jungle Lord); the numbers are those of the Beast Master text it repeats.
  "one lst-level": "one 1st-level",
  "two and- level": "two 2nd-level",
  "in thejungle": "in the jungle",

  "At 4th level. the": "At 4th level, the",
  "18th). the": "18th), the",
  "eidolons\uFFFD base": "eidolons' base",
  "papier-m xch x": "papier-mâché",
  "summoner\uFFFDs normal": "summoner's normal",
  "you a gain a": "you gain a",
};

const PHRASE_RE = new RegExp(
  `\\b(?:${Object.keys(PHRASES)
    .map((phrase) => phrase.replace(/[.?)]/g, "\\$&"))
    .join("|")})\\b`,
  "g",
);

/** Windows-1252 double quotes that were decoded as Latin-1 control characters. */
const C1_QUOTES: Readonly<Record<string, string>> = { "\u0093": "“", "\u0094": "”" };

export function repairText(text: string): string {
  return text
    .replace(LIGATURE_SPLIT_RE, "$1")
    .replace(BENEFIT_SPLIT_RE, "$1")
    .replace(LONE_F_SPLIT_RE, "f")
    .replace(TRAILING_F_GAP_RE, "")
    .replace(PHRASE_RE, (phrase) => PHRASES[phrase]!)
    .replace(/[\u0093\u0094]/g, (quote) => C1_QUOTES[quote]!);
}

/** `JSON.parse`/YAML `parse` reviver applying `repairText` to every string value. */
export function reviveRepairedText(_key: unknown, value: unknown): unknown {
  return typeof value === "string" ? repairText(value) : value;
}
