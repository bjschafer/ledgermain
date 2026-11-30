/** Rules for the unique witch patron drawbacks in Blood of the Coven. */

import type { Change, ContextNote } from "@pf1/schema";

export interface WitchPatronDrawback {
  /** Paraphrased rules text, shown with the patron's class features. */
  summary: string;
  changes: Change[];
  contextNotes: ContextNote[];
  allowedAlignments?: readonly string[];
  noCastingInMetalArmor?: true;
  dailyReminder?: string;
  damageDie?: 3 | 6;
  dailyReroll?: true;
  lightBlindness?: true;
  requiresOriginalAlignment?: true;
}

/** Keyed by vendored patron id (`RefData.witchPatrons`). */
export const WITCH_PATRON_DRAWBACKS: Readonly<Record<string, WitchPatronDrawback>> = {
  celestial_agenda: {
    summary:
      "You must be good. You take a -2 penalty on Bluff, Intimidate, Sleight of Hand, and any other skill check to deceive or threaten.",
    changes: [
      { formula: "-2", target: "skill.blf", type: "untyped" },
      { formula: "-2", target: "skill.int", type: "untyped" },
      { formula: "-2", target: "skill.slt", type: "untyped" },
    ],
    contextNotes: [
      {
        target: "skills",
        text: "Celestial Agenda: -2 on any other skill check made to deceive or threaten (a Disguise check, say).",
      },
    ],
    allowedAlignments: ["LG", "NG", "CG"],
  },
  empath: {
    summary: "You take a -5 penalty on saving throws against emotion effects.",
    changes: [{ formula: "-5", target: "will", type: "untyped", saveCategories: ["emotion"] }],
    contextNotes: [],
  },
  fey_gifts: {
    summary:
      "Once per day the GM can make you reroll one ability check, attack roll, saving throw, or skill check and take the worse result.",
    changes: [],
    contextNotes: [],
    dailyReroll: true,
  },
  green_whispers: {
    summary:
      "Touching iron or steel deals you 1d3 damage each round of contact, and you can't cast spells while wearing metal armor.",
    changes: [],
    contextNotes: [],
    noCastingInMetalArmor: true,
    damageDie: 3,
  },
  hags_calling: {
    summary:
      "You can't use the aid another action, and other creatures' aid another doesn't help you.",
    changes: [],
    contextNotes: [],
  },
  infernal_contract: {
    summary:
      "When you die, your soul goes to Abaddon, the Abyss, or Hell, and only extraordinary means can raise or resurrect you. Each day when you prepare spells, you deal 1d6 damage to yourself.",
    changes: [],
    contextNotes: [],
    dailyReminder: "Infernal Contract: roll 1d6 and record your sacrifice in Patron Drawback.",
    damageDie: 6,
  },
  shadowbound: {
    summary:
      "You gain light blindness: sudden exposure to bright light blinds you for 1 round, and you're dazzled for as long as you stay in bright light.",
    changes: [],
    contextNotes: [],
    lightBlindness: true,
  },
  the_condition_of_all: {
    summary:
      "If your alignment changes after your first witch level, you lose your spellcasting and hexes (not your familiar) until you return to your original alignment.",
    changes: [],
    contextNotes: [],
    requiresOriginalAlignment: true,
  },
  touched_by_the_outer_gods: {
    summary:
      "You take a -2 penalty on saving throws against confusion and emotion effects, and such an effect still affects you for at least 1 round when you save.",
    changes: [
      {
        formula: "-2",
        target: "will",
        type: "untyped",
        saveCategories: ["confusion", "emotion"],
      },
    ],
    contextNotes: [
      {
        target: "will",
        text: "Touched by the Outer Gods: a confusion or emotion effect still lasts at least 1 round when you save.",
      },
    ],
  },
};
