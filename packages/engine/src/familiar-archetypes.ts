/**
 * Familiar archetypes: hand-authored catalog of the published PF1 familiar
 * archetypes (Ultimate Wilderness pp. 210-213, Familiar Folio pp. 10-14,
 * Animal Archive pp. 20-21, Plane-Hopper's Handbook p. 26, Wilderness Origins
 * pp. 20-21). Like a class archetype, each one trades some of the base
 * familiar abilities (`FAMILIAR_SPECIAL_ABILITIES`) for its own, and two can
 * combine only when they don't replace or alter the same ability.
 *
 * Familiar Folio's bloodline and patron familiars are deliberately absent:
 * they trade away the MASTER's bloodline power or patron spell timing, not a
 * familiar ability, so they aren't archetypes of the familiar.
 *
 * Each entry's `apply` returns what it does at the familiar's current level:
 * text abilities for the tracker plus the numbers `deriveFamiliar` folds
 * into the stat block. Situational riders (aid another, delivering a touch
 * spell, a once-a-day transformation) stay in the ability text.
 */

import type { AbilityId, CharacterDoc, FamiliarArchetypePick } from "@pf1/schema";

import {
  familiarIntScore,
  type BaseFamiliar,
  type FamiliarSpecialAbility,
  type FlyManeuverability,
} from "./familiar.js";
import type { FamiliarSlaDef } from "./improved-familiars/types.js";

/** The base familiar abilities (and progressions) an archetype can replace or alter. */
export type FamiliarFeatureKey =
  | "alertness"
  | "improvedEvasion"
  | "shareSpells"
  | "empathicLink"
  | "deliverTouchSpells"
  | "speakWithMaster"
  | "speakWithAnimals"
  | "spellResistance"
  | "scryOnFamiliar"
  | "intProgression"
  | "naturalArmor"
  | "skillRanks"
  | "masterBonus";

/** Player-facing names for {@link FamiliarFeatureKey}, for "Replaces ..." lines and conflict reasons. */
export const FAMILIAR_FEATURE_LABELS: Readonly<Record<FamiliarFeatureKey, string>> = {
  alertness: "Alertness",
  improvedEvasion: "Improved Evasion",
  shareSpells: "Share Spells",
  empathicLink: "Empathic Link",
  deliverTouchSpells: "Deliver Touch Spells",
  speakWithMaster: "Speak with Master",
  speakWithAnimals: "Speak with Animals of Its Kind",
  spellResistance: "Spell Resistance",
  scryOnFamiliar: "Scry on Familiar",
  intProgression: "Intelligence progression",
  naturalArmor: "natural armor progression",
  skillRanks: "shared skill ranks",
  masterBonus: "master bonus",
};

/** One sub-choice an archetype asks for. `kind: "skill"` options are every skill id; the UI labels them. */
export interface FamiliarArchetypeChoiceDef {
  key: string;
  label: string;
  kind: "list" | "skill";
  options: readonly { value: string; label: string }[];
}

/** What an archetype's `apply` and `choices` see. */
export interface FamiliarArchetypeContext {
  /** The familiar's level (the master's level, as everywhere in `familiar.ts`). */
  level: number;
  /** The master's caster level, for abilities keyed to it. */
  casterLevel: number;
  /** This archetype's own sub-choices (`FamiliarArchetypePick.choices`). */
  choices: Readonly<Record<string, string>>;
  species: BaseFamiliar;
  /** Improved species or an applied Improved Familiar template. */
  improved: boolean;
  /** An improved species' own printed Intelligence. */
  ownInt?: number;
  /** The master's arcane school (`build.wizardSchool`). */
  wizardSchool?: string;
  /** Whether the master has the Greater School Familiar feat. */
  greaterSchoolFamiliar: boolean;
}

/** One skill modifier an archetype grants the familiar. `value` may scale with the familiar's ranks. */
export interface FamiliarArchetypeSkillMod {
  /** Skill ids; a bare family id ("prf", "kar") also matches its subskills. */
  skills: readonly string[];
  type: string;
  value: number | ((ranks: number) => number);
  source: string;
}

/** An extra attack line, resolved by `deriveFamiliar` at BAB + Dex + size. */
export interface FamiliarArchetypeAttack {
  name: string;
  damageDice: string;
  note: string;
}

/** Everything an archetype contributes at the familiar's current level. */
export interface FamiliarArchetypeGrant {
  /** Text abilities, already level-gated. One named like a base ability supersedes it. */
  abilities: FamiliarSpecialAbility[];
  slas?: FamiliarSlaDef[];
  classSkills?: readonly string[];
  skillMods?: FamiliarArchetypeSkillMod[];
  /** Fixed Intelligence score, replacing the progression. */
  intScore?: number;
  /** Charisma rises to at least this. */
  chaFloor?: number;
  abilityBonus?: Partial<Record<AbilityId, number>>;
  /** Max HP as this fraction of the master's (default 1/2). */
  hpFraction?: number;
  /** Level the natural armor adjustment is read at, in place of the familiar's own. */
  naturalArmorLevel?: number;
  /** Raise the level-based natural armor adjustment by half (minimum +1). */
  naturalArmorBoost?: boolean;
  /** Use the familiar's own ranks (`FamiliarBuild.skillRanks`) instead of the master's. */
  ownSkillRanks?: boolean;
  /** Speeds the familiar gains when it has none in that mode. */
  grantSpeeds?: Record<string, number>;
  /** Speed added to a mode the familiar already has. */
  addSpeeds?: Record<string, number>;
  /** Maneuverability for a granted fly speed. */
  flyManeuverability?: FlyManeuverability;
  /** Steps of fly maneuverability improvement. */
  flyManeuverSteps?: number;
  attacks?: FamiliarArchetypeAttack[];
  dr?: string;
  resist?: string[];
  immune?: string[];
  languages?: string[];
  /** The familiar can't communicate by language at all. */
  noLanguages?: boolean;
  notes?: string[];
}

export interface FamiliarArchetype {
  id: string;
  name: string;
  source: string;
  summary: string;
  /** Base abilities removed outright. */
  replaces: readonly FamiliarFeatureKey[];
  /** Base abilities kept but changed (an ability of the same name in `apply` supersedes the base text). */
  alters: readonly FamiliarFeatureKey[];
  /** Can't combine with any other archetype. */
  exclusive?: boolean;
  /** Published special requirement, shown with the archetype. */
  requirement?: string;
  /** Feat the master must have (name slug), checked against RefData by the picker. */
  requiredFeat?: string;
  /** Why this archetype can't apply to this familiar or master, if it can't. */
  blockedFor?: (doc: CharacterDoc, ctx: FamiliarArchetypeBlockContext) => string | undefined;
  /** Soft warnings for prose requirements the doc gives a hint about. */
  warnings?: (doc: CharacterDoc) => string[];
  choices?: (ctx: FamiliarArchetypeContext) => FamiliarArchetypeChoiceDef[];
  apply: (ctx: FamiliarArchetypeContext) => FamiliarArchetypeGrant;
}

export interface FamiliarArchetypeBlockContext {
  speciesId: string;
  improved: boolean;
}

const KNOWLEDGE_SKILLS = [
  "kar",
  "kdu",
  "ken",
  "kge",
  "khi",
  "klo",
  "kna",
  "kno",
  "kpl",
  "kre",
] as const;

const VERMIN_SPECIES: ReadonlySet<string> = new Set([
  "scorpion",
  "centipede",
  "king-crab",
  "spider",
]);

const SPEAKING_SPECIES: ReadonlySet<string> = new Set(["raven", "thrush"]);

const CLASSICAL_SCHOOLS: Readonly<Record<string, string>> = {
  abj: "Abjuration",
  con: "Conjuration",
  div: "Divination",
  enc: "Enchantment",
  evo: "Evocation",
  ill: "Illusion",
  nec: "Necromancy",
  trs: "Transmutation",
};

const half = (level: number) => Math.floor(level / 2);

/** Alertness, Persuasive, Deceitful: +2 on two skills, +4 at 10 ranks. */
function skillPairFeat(name: string, skills: readonly string[]): FamiliarArchetypeSkillMod {
  return {
    skills,
    type: "untyped",
    value: (ranks) => (ranks >= 10 ? 4 : 2),
    source: `${name} (bonus feat)`,
  };
}

function ability(name: string, minLevel: number, detail: string): FamiliarSpecialAbility {
  return { name, minLevel, detail };
}

function atWill(archetype: string, spell: string, level: number): FamiliarSlaDef {
  return {
    slug: `${archetype}-${spell.replace(/[^a-z]+/gi, "-").toLowerCase()}`,
    name: spell,
    frequency: "atWill",
    cl: level,
  };
}

function perDay(
  archetype: string,
  spell: string,
  uses: number,
  cl: number,
  note?: string,
): FamiliarSlaDef {
  return {
    slug: `${archetype}-${spell.replace(/[^a-z]+/gi, "-").toLowerCase()}`,
    name: spell,
    frequency: { uses, per: "day" },
    cl,
    ...(note !== undefined && { note }),
  };
}

/** Keep the abilities the familiar has reached. */
function gate(level: number, list: FamiliarSpecialAbility[]): FamiliarSpecialAbility[] {
  return list.filter((a) => a.minLevel <= level);
}

const ELEMENTS = [
  { value: "air", label: "Air" },
  { value: "earth", label: "Earth" },
  { value: "fire", label: "Fire" },
  { value: "water", label: "Water" },
] as const;

const ELEMENT_LANGUAGE: Readonly<Record<string, string>> = {
  air: "Auran",
  earth: "Terran",
  fire: "Ignan",
  water: "Aquan",
};

const SOULBOUND_SLAS: Readonly<Record<string, { label: string; spell: string }>> = {
  CN: { label: "Chaotic neutral", spell: "rage" },
  LN: { label: "Lawful neutral", spell: "suggestion" },
  N: { label: "Neutral", spell: "deep slumber" },
  NE: { label: "Neutral evil", spell: "inflict serious wounds" },
  NG: { label: "Neutral good", spell: "heroism" },
};

const ABJURATION_ENERGIES = ["acid", "cold", "electricity", "fire", "sonic"];
const EVOCATION_ENERGIES = ["acid", "cold", "electricity", "fire"];

/** Lesser and greater school-familiar powers, by school. */
function schoolPowers(ctx: FamiliarArchetypeContext): FamiliarArchetypeGrant {
  const school = ctx.wizardSchool ?? "";
  const energy = ctx.choices.energy;
  const greater = ctx.greaterSchoolFamiliar;
  const lvl = ctx.level;
  const out: FamiliarArchetypeGrant = { abilities: [] };
  const add = (name: string, detail: string) => out.abilities.push(ability(name, 1, detail));
  switch (school) {
    case "abj": {
      const resist = Math.max(1, half(lvl));
      add(
        "Energy Block",
        `Resistance ${resist} to ${energy ?? "a chosen energy type"}, which it can share with one ally within 5 feet; you can change the type as a standard action. Immune to magic missile.`,
      );
      if (energy && ABJURATION_ENERGIES.includes(energy)) out.resist = [`${energy} ${resist}`];
      if (greater)
        add(
          "Disruptive Spirit",
          "A creature it hits with a natural attack is subject to a targeted dispel magic at your caster level, once per creature per 24 hours. Not while delivering a touch spell.",
        );
      break;
    }
    case "con":
      add(
        "Master's Side",
        "Dimension door to your side, 3 + its Int modifier times per day (minimum 1).",
      );
      if (greater)
        add(
          "Summoned Shell",
          "When you cast summon monster with it in range, it can inhabit one summoned creature, keeping its own mental scores and familiar powers.",
        );
      break;
    case "div":
      add(
        "Ever Ready",
        "You and it roll initiative separately and you may trade results. It gains your forewarned power and always acts in the surprise round.",
      );
      if (greater)
        add(
          "Greater Scry on Familiar",
          "You can scry on it at will, as greater scrying, even before you would gain scry on familiar.",
        );
      break;
    case "enc":
      add(
        "Manipulative Abettor",
        "+2 to the save DC of your enchantment spells against a creature whose square it shares.",
      );
      if (greater)
        add(
          "Puppet Master",
          "Once per day, a melee touch forces a Will save (DC 10 + half its HD + its Cha modifier) or the target is charmed as charm monster while it stays conscious and within 5 feet.",
        );
      break;
    case "evo":
      add(
        "Energy Boost",
        `Resistance 10 to ${energy ?? "a chosen energy type"}. An ally's evocation spell of that energy cast within 5 feet of it deals extra damage equal to the spell's level.`,
      );
      if (energy && EVOCATION_ENERGIES.includes(energy)) {
        if (greater) out.immune = [energy];
        else out.resist = [`${energy} 10`];
      }
      if (greater)
        add(
          "Eldritch Battery",
          "Immune to the chosen energy. It can absorb your evocation spell of that energy and cast it once within 1 minute as a spell-like ability at half your caster level.",
        );
      break;
    case "ill":
      add(
        "Illusory Maestro",
        "As a move action you can hand it control of a concentration illusion; the illusion's DC rises by 1 while it concentrates.",
      );
      if (greater)
        add(
          "Phantom Swarm",
          "As a standard action it becomes an illusory swarm: 1d6 swarm attack, distraction DC 10 + its Con modifier, disbelief DC 10 + half your level + its Cha modifier.",
        );
      break;
    case "nec":
      add(
        "Spirit Warden",
        `Its aid another on an attack lets the attack deal full damage to incorporeal creatures. Against a haunt it always acts in the surprise round and its touch deals ${Math.max(1, half(lvl))}d6.`,
      );
      if (greater) {
        add(
          "One With the Negative",
          "Healed by negative energy, immune to energy drain, constant hide from undead, and its natural attacks give a living creature 1 negative level once per day.",
        );
        out.immune = ["energy drain"];
      }
      break;
    case "trs":
      add(
        "Dispel Bait",
        "You can imbue it with a spell or open slot; it can spend that slot to stop one of your transmutations within 10 feet from being dispelled.",
      );
      if (greater)
        add(
          "Infinite Forms",
          "Once per day it can become any standard animal familiar, changing the bonus it grants you.",
        );
      break;
  }
  return out;
}

/**
 * Every modeled familiar archetype, keyed by id. Ids are stored in
 * `FamiliarBuild.archetypes`, so treat them as frozen once shipped.
 */
export const FAMILIAR_ARCHETYPES: Readonly<Record<string, FamiliarArchetype>> = {
  ambassador: {
    id: "ambassador",
    name: "Ambassador",
    source: "Ultimate Wilderness p. 210",
    summary: "Speaks on its master's behalf.",
    replaces: ["alertness", "intProgression"],
    alters: [],
    requirement: "Must be able to speak a language (a raven, a thrush, or an improved familiar).",
    blockedFor: (_doc, { speciesId, improved }) =>
      improved || SPEAKING_SPECIES.has(speciesId)
        ? undefined
        : "Needs a familiar that can speak (a raven, a thrush, or an improved familiar)",
    apply: ({ level, ownInt, improved }) => ({
      abilities: [
        ability(
          "Persuasive",
          1,
          "Bonus feat: +2 on Diplomacy and Intimidate (+4 at 10 ranks). Replaces granting you Alertness.",
        ),
        ability(
          "Enhanced Personality",
          1,
          "Its Charisma rises to the Intelligence a familiar of its level would have; its Intelligence stays at its starting score.",
        ),
      ],
      classSkills: ["blf", "dip", "int"],
      skillMods: [skillPairFeat("Persuasive", ["dip", "int"])],
      intScore: improved ? Math.max(6, ownInt ?? 0) : 6,
      chaFloor: familiarIntScore(level),
    }),
  },
  "animal-exemplar": {
    id: "animal-exemplar",
    name: "Animal Exemplar",
    source: "Ultimate Wilderness p. 210",
    summary: "A paragon of its species that commands others of its kind.",
    replaces: ["deliverTouchSpells", "spellResistance", "scryOnFamiliar"],
    alters: ["speakWithAnimals"],
    requirement: "Can't be an improved familiar, a vermin, or another nonanimal familiar.",
    blockedFor: (_doc, { speciesId, improved }) =>
      improved
        ? "Can't be an improved familiar"
        : VERMIN_SPECIES.has(speciesId)
          ? "Can't be a vermin"
          : undefined,
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Speak with Animals of Its Kind",
          3,
          "The familiar can communicate with animals of approximately its own kind.",
        ),
        ability(
          "Influence Animals",
          7,
          `Wild empathy as a level ${level} druid with a +4 racial bonus, only with animals of its kind. Charm animal 3/day from 11th level and dominate animal 1/day from 13th, both only against its kind.`,
        ),
      ]),
      slas: [
        ...(level >= 11
          ? [perDay("animal-exemplar", "charm animal", 3, level, "animals of its kind only")]
          : []),
        ...(level >= 13
          ? [perDay("animal-exemplar", "dominate animal", 1, level, "animals of its kind only")]
          : []),
      ],
      classSkills: ["han"],
    }),
  },
  "arcane-amplifier": {
    id: "arcane-amplifier",
    name: "Arcane Amplifier",
    source: "Wilderness Origins p. 20",
    summary: "Strengthens the touch spells it delivers.",
    replaces: [
      "alertness",
      "improvedEvasion",
      "speakWithAnimals",
      "spellResistance",
      "scryOnFamiliar",
    ],
    alters: [],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Echo",
          1,
          `${level >= 13 ? 3 : level >= 8 ? 2 : 1}/day when delivering a touch spell, apply Extend Spell to it.`,
        ),
        ability(
          "Reverberate",
          7,
          `${level >= 11 ? 2 : 1}/day when delivering a touch spell, apply Empower Spell or heighten it by 2 levels.`,
        ),
        ability(
          "Resonate",
          13,
          "1/day when delivering a touch spell, apply Maximize Spell. Only one of echo, reverberate, or resonate per casting.",
        ),
      ]),
    }),
  },
  decoy: {
    id: "decoy",
    name: "Decoy",
    source: "Familiar Folio p. 10",
    summary: "Misdirects its master's enemies.",
    replaces: ["alertness", "speakWithMaster", "speakWithAnimals", "spellResistance"],
    alters: [],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Deceitful",
          1,
          "Bonus feat: +2 on Bluff and Disguise (+4 at 10 ranks). Replaces granting you Alertness.",
        ),
        ability(
          "Mockingbird",
          5,
          "Speaks any of your languages; from 7th level it mimics your voice perfectly.",
        ),
        ability(
          "Master's Guise",
          11,
          "Takes your exact likeness as alter self for 1 minute per caster level, then must stay in its own form as long before changing again.",
        ),
      ]),
      classSkills: ["blf"],
      skillMods: [skillPairFeat("Deceitful", ["blf", "dis"])],
    }),
  },
  egotist: {
    id: "egotist",
    name: "Egotist",
    source: "Ultimate Wilderness p. 210",
    summary: "Believes itself the real master of the pair.",
    replaces: ["deliverTouchSpells", "scryOnFamiliar"],
    alters: ["alertness", "masterBonus", "speakWithMaster"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Alertness",
          1,
          "The egotist has the Alertness feat itself, and its familiar bonus applies to it, not to you.",
        ),
        ability(
          "Speak with Master",
          3,
          "The familiar and master can converse as if sharing a language.",
        ),
        ability(
          "Receive Touch Spells",
          5,
          "As a standard action it demands a touch spell; until its next turn you can cast it on the egotist as a ranged touch in close range, as Reach Spell.",
        ),
        ability("Scry on Master", 11, "Once per day it can scry on you, as the scrying spell."),
      ]),
      classSkills: ["int"],
      skillMods: [skillPairFeat("Alertness", ["per", "sen"])],
    }),
  },
  "elemental-familiar": {
    id: "elemental-familiar",
    name: "Elemental Familiar",
    source: "Plane-Hopper's Handbook p. 26",
    summary: "Suffused with the power of an elemental plane.",
    replaces: ["improvedEvasion", "speakWithAnimals"],
    alters: [],
    choices: ({ choices, species }) => [
      { key: "element", label: "Element", kind: "list", options: ELEMENTS },
      ...(choices.element === "air" && species.speeds.fly !== undefined
        ? [
            {
              key: "flight",
              label: "Flight",
              kind: "list" as const,
              options: [
                { value: "speed", label: "+10 ft. fly speed" },
                { value: "maneuverability", label: "Better maneuverability" },
              ],
            },
          ]
        : []),
    ],
    apply: ({ level, choices, species }) => {
      const element = choices.element;
      const out: FamiliarArchetypeGrant = {
        abilities: [
          ability(
            "Elemental Manifestation",
            1,
            element === undefined
              ? "Choose an element to gain its manifestation."
              : ({
                  air: "Fly speed (20 ft., good) or a better existing one. Counts as three sizes larger against wind.",
                  earth: "The natural armor it gains from your level rises by half (minimum +1).",
                  fire: "Spits fire as a ranged touch attack (30 ft.) once every 1d4 rounds.",
                  water:
                    "Breathes water and swims 20 ft. (or 10 ft. faster). Bonus to CMD against bull rush, drag, reposition, and trip.",
                }[element] ?? "Choose an element to gain its manifestation."),
          ),
        ],
      };
      if (element === undefined || !ELEMENT_LANGUAGE[element]) return out;
      out.notes = [`Elemental subtype: ${element}.`];
      out.languages = [ELEMENT_LANGUAGE[element]!];
      out.abilities.push(
        ability("Elemental Speech", 1, `Speaks and understands ${ELEMENT_LANGUAGE[element]}.`),
      );
      if (element === "air") {
        if (species.speeds.fly === undefined) {
          out.grantSpeeds = { fly: 20 };
          out.flyManeuverability = "good";
        } else if (choices.flight === "maneuverability") {
          out.flyManeuverSteps = 1;
        } else if (choices.flight === "speed") {
          out.addSpeeds = { fly: 10 };
        }
      } else if (element === "earth") {
        out.naturalArmorBoost = true;
      } else if (element === "fire") {
        out.attacks = [
          {
            name: "Fire spit",
            damageDice: `${Math.max(1, Math.floor(level / 3))}d4`,
            note: "fire, ranged touch, 30 ft., once every 1d4 rounds",
          },
        ];
      } else if (element === "water") {
        if (species.speeds.swim === undefined) out.grantSpeeds = { swim: 20 };
        else out.addSpeeds = { swim: 10 };
        out.notes.push("Breathes water.");
      }
      return out;
    },
  },
  emissary: {
    id: "emissary",
    name: "Emissary",
    source: "Ultimate Wilderness p. 210",
    summary: "Touched by the divine; a moral compass for its master.",
    replaces: ["alertness", "shareSpells", "deliverTouchSpells"],
    alters: [],
    requirement: "Its master must worship a single deity.",
    warnings: (doc) =>
      doc.identity.deity?.trim() ? [] : ["Requires a master who worships a single deity"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Share Will",
          1,
          "When it or you fails a save against a mind-affecting effect that targets only one of you, the other can also save; a success counts for both (once per 24 hours), a failure affects both.",
        ),
        ability(
          "Domain Influence",
          3,
          "Once per day, uses one 1st-level domain power (3 + Wis uses/day kind) from a domain of your deity.",
        ),
      ]),
      slas: [atWill("emissary", "guidance", level)],
      classSkills: ["hea", "kre", "sen"],
    }),
  },
  figment: {
    id: "figment",
    name: "Figment",
    source: "Ultimate Wilderness p. 211",
    summary: "Born from its master's imagination.",
    replaces: ["improvedEvasion", "deliverTouchSpells", "speakWithAnimals", "scryOnFamiliar"],
    alters: [],
    requirement:
      "Can't serve as a witch's familiar, a shaman's spirit animal, or another spell-granting familiar.",
    warnings: spellGrantingWarning,
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Recurring Dream",
          1,
          "If it dies it returns with 1 HP after your next full night's sleep. It vanishes beyond 100 feet of you, in an antimagic field, or while you sleep, until you next regain spells. Can't use divination abilities.",
        ),
        ability(
          "Manifest Dreams",
          3,
          `After each full night's rest, apply ${level >= 13 ? 3 : level >= 7 ? 2 : 1} evolution point${level >= 7 ? "s" : ""} of eidolon evolutions with no base form requirement.`,
        ),
      ]),
      hpFraction: 1 / 4,
    }),
  },
  infiltrator: {
    id: "infiltrator",
    name: "Infiltrator",
    source: "Ultimate Wilderness p. 211",
    summary: "A skilled spy.",
    replaces: ["improvedEvasion", "speakWithAnimals", "spellResistance"],
    alters: ["alertness", "shareSpells"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Alertness",
          1,
          "The infiltrator has the Alertness feat itself instead of granting it to you.",
        ),
        ability(
          "Share Spells",
          1,
          'You can share only divination spells with a target of "you" with it.',
        ),
        ability(
          "Uncanny Stealth",
          1,
          `Uncanny dodge and improved uncanny dodge as a level ${level} rogue.`,
        ),
        ability(
          "Scry on Familiar",
          7,
          "You can scry on it for up to 1 minute per level per day, in 1-minute increments.",
        ),
        ability(
          "Telepathic Bond",
          11,
          "A permanent telepathic bond with you, unlimited range on the same plane.",
        ),
      ]),
      classSkills: ["blf", "dis"],
      skillMods: [skillPairFeat("Alertness", ["per", "sen"])],
    }),
  },
  mascot: {
    id: "mascot",
    name: "Mascot",
    source: "Ultimate Wilderness p. 211",
    summary: "The heart of the whole party.",
    replaces: [
      "alertness",
      "improvedEvasion",
      "speakWithMaster",
      "speakWithAnimals",
      "spellResistance",
      "scryOnFamiliar",
    ],
    alters: ["empathicLink", "shareSpells", "deliverTouchSpells"],
    apply: ({ level }) => {
      const team = 1 + Math.floor(level / 3);
      return {
        abilities: gate(level, [
          ability(
            "Affinity for My Team",
            1,
            `Its team is you plus up to ${team - 1} other member${team - 1 === 1 ? "" : "s"}; it can add or remove one per day.`,
          ),
          ability("Empathic Link", 1, "Empathic link with you and every member of its team."),
          ability(
            "Lucky Mascot",
            1,
            "When it aids another on a team member's attack or AC, that member also gains +1 luck to AC for 1 round.",
          ),
          ability(
            "Share Spells",
            3,
            "Shared spells work at your caster level - 2, and it can share any team member's spells.",
          ),
          ability(
            "Deliver Touch Spells",
            5,
            "Delivers any team member's touch spells, at the caster's level - 2.",
          ),
          ability(
            "Speak with Team",
            7,
            "Speaks with every team member as if using speak with master.",
          ),
          ability(
            "Heart of the Team",
            13,
            "Once per day as a full-round action, treats any team member as its master for BAB, HD, HP, saves, and skill ranks.",
          ),
        ]),
        classSkills: ["prf"],
      };
    },
  },
  mauler: {
    id: "mauler",
    name: "Mauler",
    source: "Ultimate Wilderness p. 212",
    summary: "Cares only for the thrill of battle.",
    replaces: ["speakWithMaster", "speakWithAnimals", "deliverTouchSpells", "spellResistance"],
    alters: ["intProgression"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Bond Forged in Blood",
          1,
          "Can't communicate by language. From 5th level, when you drop a foe with at least half your level in HD below 0 HP, you and it gain +2 morale on attack and damage rolls for 1 round.",
        ),
        ability(
          "Increased Strength",
          3,
          "+1 Strength at 3rd level and every 2 levels after; its Intelligence stays at 6.",
        ),
        ability(
          "Battle Form",
          3,
          "3/day as a standard action, becomes Medium with a +2 size bonus to Strength (plus the usual size-change adjustments). A polymorph effect.",
        ),
        ability("Damage Reduction", 11, "DR 5/magic."),
      ]),
      classSkills: ["int"],
      intScore: 6,
      abilityBonus: level >= 3 ? { str: Math.floor((level - 1) / 2) } : undefined,
      noLanguages: true,
      ...(level >= 11 && { dr: "5/magic" }),
    }),
  },
  "occult-messenger": {
    id: "occult-messenger",
    name: "Occult Messenger",
    source: "Wilderness Origins p. 21",
    summary: "An envoy of strange powers.",
    replaces: ["alertness", "deliverTouchSpells"],
    alters: [],
    apply: ({ level }) => ({
      abilities: [
        ability(
          "See the Unseen",
          1,
          "While it's within arm's reach, you gain the Psychic Sensitivity feat.",
        ),
        ability(
          "Teacher from Afar",
          1,
          `While it's within arm's reach, +${half(level)} competence on your psychic skill unlocks.`,
        ),
      ],
    }),
  },
  parasite: {
    id: "parasite",
    name: "Parasite",
    source: "Wilderness Origins p. 21",
    summary: "Burrows into a host and rides its senses.",
    replaces: [
      "improvedEvasion",
      "shareSpells",
      "deliverTouchSpells",
      "speakWithAnimals",
      "spellResistance",
      "scryOnFamiliar",
    ],
    alters: [],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Infest",
          1,
          `Full-round action: infests a willing or helpless creature two or more sizes larger, dealing 1d6 Con damage, and uses its senses. Noticing takes Heal or Sense Motive against its Bluff; removal takes Heal against its Stealth or break enchantment against DC ${11 + level}.`,
        ),
        ability(
          "Puppeteer",
          3,
          `Once per day it controls its host as ${level >= 15 ? "dominate monster" : level >= 7 ? "dominate person" : "suggestion"}, with the save DC as if you cast the spell.`,
        ),
      ]),
    }),
  },
  pilferer: {
    id: "pilferer",
    name: "Pilferer",
    source: "Ultimate Wilderness p. 212",
    summary: "A stealthy thief and spy.",
    replaces: ["alertness", "improvedEvasion", "deliverTouchSpells", "speakWithAnimals"],
    alters: [],
    apply: ({ level, casterLevel }) => ({
      abilities: gate(level, [
        ability(
          "Improved Steal",
          1,
          "Bonus feat. Replaces granting you Alertness. Greater Steal joins it at 9th level.",
        ),
        ability(
          "Nondetection",
          1,
          `Constant nondetection at caster level ${level}; DC ${15 + casterLevel} to penetrate.`,
        ),
        ability("Sneak", 3, `+${half(level)} competence on Sleight of Hand and Stealth.`),
      ]),
      classSkills: ["dev", "esc", "slt"],
      skillMods:
        level >= 3
          ? [{ skills: ["slt", "ste"], type: "competence", value: half(level), source: "Sneak" }]
          : [],
    }),
  },
  prankster: {
    id: "prankster",
    name: "Prankster",
    source: "Ultimate Wilderness p. 212",
    summary: "Plays tricks on friend and foe alike.",
    replaces: [
      "alertness",
      "improvedEvasion",
      "shareSpells",
      "deliverTouchSpells",
      "spellResistance",
    ],
    alters: ["empathicLink", "scryOnFamiliar"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Autonomous Link",
          1,
          "It can hide its feelings through the empathic link, or project a false one with Bluff against your Sense Motive.",
        ),
        ability(
          "Improved Dirty Trick",
          1,
          "Bonus feat. Replaces granting you Alertness. Greater Dirty Trick joins it at 11th level.",
        ),
        ability(
          "Glib Comedy",
          3,
          `+${half(level)} competence on Bluff, Disguise, and Perform (comedy).`,
        ),
        ability(
          "Unreliable Narrator",
          13,
          "When you scry on it, it can fool that scrying with false vision.",
        ),
      ]),
      slas: [
        atWill("prankster", "ghost sound", level),
        atWill("prankster", "mage hand", level),
        atWill("prankster", "prestidigitation", level),
      ],
      classSkills: ["blf", "dis", "prf.comedy", "slt"],
      skillMods:
        level >= 3
          ? [
              {
                skills: ["blf", "dis", "prf.comedy"],
                type: "competence",
                value: half(level),
                source: "Glib Comedy",
              },
            ]
          : [],
    }),
  },
  protector: {
    id: "protector",
    name: "Protector",
    source: "Ultimate Wilderness p. 212",
    summary: "Devoted enough to die for its master.",
    replaces: [
      "alertness",
      "improvedEvasion",
      "deliverTouchSpells",
      "speakWithAnimals",
      "spellResistance",
    ],
    alters: [],
    requirement: "A tumor familiar can't be a protector.",
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Loyal Bodyguard",
          1,
          "Bonus feats: Bodyguard and Combat Reflexes. While sharing your square it can aid your AC with Bodyguard without threatening the attacker.",
        ),
        ability(
          "Shield Master",
          5,
          "While you touch, you can split hit point damage either of you takes evenly between you, as shield other.",
        ),
        ability(
          "Able Defender",
          11,
          "Bonus feat: In Harm's Way. Its hit points equal your full total.",
        ),
      ]),
      ...(level >= 11 && { hpFraction: 1 }),
    }),
  },
  sage: {
    id: "sage",
    name: "Sage",
    source: "Ultimate Wilderness p. 213",
    summary: "A haughty master of useful facts.",
    replaces: ["alertness", "skillRanks"],
    alters: ["intProgression", "naturalArmor"],
    apply: ({ level }) => ({
      abilities: [
        ability(
          "Dazzling Intellect",
          1,
          "Intelligence 5 + your level; natural armor rises as if your level were half.",
        ),
        ability(
          "Sage's Knowledge",
          1,
          `Every Knowledge check untrained, +${half(level)} on Knowledge checks. It has its own skill ranks (2 per level, at most your level in one skill) instead of sharing yours.`,
        ),
      ],
      classSkills: KNOWLEDGE_SKILLS,
      skillMods:
        half(level) > 0
          ? [
              {
                skills: KNOWLEDGE_SKILLS,
                type: "untyped",
                value: half(level),
                source: "Sage's Knowledge",
              },
            ]
          : [],
      intScore: 5 + level,
      naturalArmorLevel: half(level),
      ownSkillRanks: true,
    }),
  },
  "school-familiar": {
    id: "school-familiar",
    name: "School Familiar",
    source: "Familiar Folio p. 14",
    summary: "Bound to its master's arcane school.",
    replaces: [],
    alters: ["shareSpells", "deliverTouchSpells"],
    exclusive: true,
    requirement:
      "Requires the School Familiar feat and a specialized arcane school. Can't have another familiar archetype.",
    requiredFeat: "school-familiar",
    blockedFor: (doc) =>
      CLASSICAL_SCHOOLS[doc.build.wizardSchool ?? ""]
        ? undefined
        : "Needs a specialized arcane school (not universalist or elemental)",
    choices: ({ wizardSchool }) =>
      wizardSchool === "abj" || wizardSchool === "evo"
        ? [
            {
              key: "energy",
              label: "Energy type",
              kind: "list",
              options: (wizardSchool === "abj" ? ABJURATION_ENERGIES : EVOCATION_ENERGIES).map(
                (e) => ({ value: e, label: e[0]!.toUpperCase() + e.slice(1) }),
              ),
            },
          ]
        : [],
    apply: (ctx) => {
      const schoolName = CLASSICAL_SCHOOLS[ctx.wizardSchool ?? ""] ?? "your school";
      const powers = schoolPowers(ctx);
      return {
        ...powers,
        abilities: [
          ability(
            "Share Spells",
            1,
            `You can share only ${schoolName.toLowerCase()} spells with it.`,
          ),
          ability(
            "Deliver Touch Spells",
            3,
            `It delivers only your ${schoolName.toLowerCase()} touch spells.`,
          ),
          ability(
            "School Cantrip",
            1,
            `Casts one ${schoolName.toLowerCase()} cantrip at will at your caster level.`,
          ),
          ability(
            "Specialty Stowaway",
            1,
            "Uses your limited-use school powers, spending twice the uses or rounds.",
          ),
          ...powers.abilities,
        ].filter((a) => a.minLevel <= ctx.level),
      };
    },
  },
  "soulbound-familiar": {
    id: "soulbound-familiar",
    name: "Soulbound Familiar",
    source: "Ultimate Wilderness p. 213",
    summary: "A soul fragment bound into an animal.",
    replaces: ["alertness", "speakWithAnimals", "scryOnFamiliar"],
    alters: [],
    requirement:
      "Can't serve as a witch's familiar, a shaman's spirit animal, or another spell-granting familiar.",
    warnings: spellGrantingWarning,
    choices: () => [
      {
        key: "alignment",
        label: "Alignment",
        kind: "list",
        options: Object.entries(SOULBOUND_SLAS).map(([value, { label }]) => ({ value, label })),
      },
      { key: "skillFocus", label: "Skill Focus", kind: "skill", options: [] },
    ],
    apply: ({ level, casterLevel, choices }) => {
      const sla = choices.alignment ? SOULBOUND_SLAS[choices.alignment] : undefined;
      const skill = choices.skillFocus;
      return {
        abilities: gate(level, [
          ability(
            "Soul Focus",
            1,
            "Its soul fragment lives in a focus crystal that can be moved to a new familiar body with its memories intact. Bonus feat: Skill Focus.",
          ),
          ability(
            "Alignment Variation",
            8,
            "A once-per-day spell-like ability set by its alignment, at your caster level - 3 (your full caster level from 13th).",
          ),
        ]),
        slas:
          sla && level >= 8
            ? [
                perDay(
                  "soulbound",
                  sla.spell,
                  1,
                  Math.max(1, level >= 13 ? casterLevel : casterLevel - 3),
                ),
              ]
            : [],
        skillMods: skill
          ? [
              {
                skills: [skill],
                type: "untyped",
                value: (ranks) => (ranks >= 10 ? 6 : 3),
                source: "Skill Focus (bonus feat)",
              },
            ]
          : [],
      };
    },
  },
  valet: {
    id: "valet",
    name: "Valet",
    source: "Ultimate Wilderness p. 213",
    summary: "A consummate personal servant.",
    replaces: ["alertness", "shareSpells", "improvedEvasion", "speakWithAnimals", "scryOnFamiliar"],
    alters: ["deliverTouchSpells"],
    apply: ({ level }) => ({
      abilities: gate(level, [
        ability(
          "Able Assistant",
          1,
          "Counts as having Cooperative Crafting with you and shares your Craft skills and item creation feats.",
        ),
        ability("Teammate", 1, "Counts as having every teamwork feat you have."),
        ability(
          "Deliver Touch Spells",
          3,
          "When delivering a harmless touch spell to a willing creature, it can move before and after, up to its speed in total.",
        ),
        ability(
          "Deliver Aid",
          7,
          "Can move before and after aid another, up to its speed in total.",
        ),
        ability(
          "Aide to All",
          13,
          "Aid another as a full-round action grants its bonus to up to three adjacent creatures.",
        ),
      ]),
      slas: [atWill("valet", "open/close", level), atWill("valet", "prestidigitation", level)],
      classSkills: ["crf", "prf", "pro"],
    }),
  },
};

function spellGrantingWarning(doc: CharacterDoc): string[] {
  return doc.identity.classes.some((c) => c.tag === "witch" || c.tag === "shaman")
    ? ["Can't be a witch's familiar or a shaman's spirit animal"]
    : [];
}

/** All archetype ids, for the picker. */
export const FAMILIAR_ARCHETYPE_IDS = Object.keys(FAMILIAR_ARCHETYPES);

/** The tracked familiar's archetype picks that name a known archetype, in pick order. */
export function familiarArchetypePicks(
  picks: readonly FamiliarArchetypePick[] | undefined,
): { pick: FamiliarArchetypePick; archetype: FamiliarArchetype }[] {
  return (picks ?? []).flatMap((pick) => {
    const archetype = FAMILIAR_ARCHETYPES[pick.id];
    return archetype ? [{ pick, archetype }] : [];
  });
}

/** Every base ability the picks replace or alter. */
export function familiarArchetypeTouches(
  picks: readonly FamiliarArchetypePick[] | undefined,
): Set<FamiliarFeatureKey> {
  const touched = new Set<FamiliarFeatureKey>();
  for (const { archetype } of familiarArchetypePicks(picks)) {
    for (const key of [...archetype.replaces, ...archetype.alters]) touched.add(key);
  }
  return touched;
}

/**
 * Why `id` can't be added to the doc's tracked familiar, or `undefined` when
 * it can. Covers the structural rules: one archetype per base ability, the
 * exclusive school familiar, and species or school restrictions. The School
 * Familiar feat needs RefData and is checked by the caller.
 */
export function familiarArchetypeBlock(
  doc: CharacterDoc,
  id: string,
  improved: boolean,
): string | undefined {
  const candidate = FAMILIAR_ARCHETYPES[id];
  const build = doc.build.familiar;
  if (!candidate || !build) return "Unknown archetype";
  const chosen = familiarArchetypePicks(build.archetypes).filter(
    ({ archetype }) => archetype.id !== id,
  );
  if (chosen.length > 0) {
    const exclusive = candidate.exclusive
      ? candidate
      : chosen.find(({ archetype }) => archetype.exclusive)?.archetype;
    if (exclusive) return `${exclusive.name} can't combine with another archetype`;
    const mine = new Set([...candidate.replaces, ...candidate.alters]);
    for (const { archetype } of chosen) {
      const shared = [...archetype.replaces, ...archetype.alters].find((k) => mine.has(k));
      if (shared)
        return `Both ${archetype.name} and ${candidate.name} change ${FAMILIAR_FEATURE_LABELS[shared]}`;
    }
  }
  return candidate.blockedFor?.(doc, { speciesId: build.speciesId, improved });
}
