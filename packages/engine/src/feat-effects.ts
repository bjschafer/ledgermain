/**
 * Hand-authored mechanical effects for feats.
 * Clean-room from the published PF1 rules — no Foundry source was consulted.
 *
 * Map key: normalized name slug (see `featNameSlug`).
 * Rationale: feat ids in RefData are opaque Foundry UUIDs that may change between
 * data versions. Slugging from the canonical human-readable name is stable and
 * human-authorable. Lookup path: doc.build.feats → refData.feats[id].name → slug.
 *
 * Target strings follow the same conventions as collect.ts / compute.ts:
 *   - saves:      "fort" | "ref" | "will" | "allSavingThrows"
 *   - AC:         "ac"  (type "dodge" routes to the dodge bucket in computeAc)
 *   - initiative: "init"
 *   - HP:         "hp"  (consumed by computeHp in compute.ts)
 *   - skills:     "skill.<id>"  (e.g. "skill.per", "skill.sen")
 *
 * Two entry shapes:
 *   StaticFeatEntry  — unconditional changes, no player selection required.
 *   ChoiceFeatEntry  — player picks a target (skill, weapon, …); collect.ts reads
 *                      `doc.build.featChoices[featId]` and calls `build(choiceId)`.
 *                      The UI renders a picker for these feats (FeatsSection.tsx).
 */

import type { AbilityId, BuffGate, CharacterDoc, ContextNote, RefData } from "@pf1/schema";

import {
  COMBAT_STANCE_REFERENCE_BUFF_IDS,
  combatStyleEffectTag,
  type CombatStanceId,
} from "./combat-stances.js";
import type { PickChoice } from "./rage-powers.js";

export interface FeatChange {
  target: string;
  type: string;
  formula: string;
  /** Same semantics as {@link Change.operator} — collect.ts passes it through. */
  operator?: "add" | "set";
  /** Same semantics as {@link Change.saveCategories} — collect.ts passes it through. */
  saveCategories?: readonly string[];
  /** Same semantics as {@link Change.maneuverCategories} — collect.ts passes it through. */
  maneuverCategories?: readonly string[];
  /** Same semantics as {@link Change.acCategories} — collect.ts passes it through. */
  acCategories?: readonly string[];
  /** Same semantics as {@link Change.activeWhenBuff} — collect.ts omits it until the toggle is active. */
  activeWhenBuff?: BuffGate;
}

/** A feat that unconditionally applies a fixed set of typed modifiers. */
export interface StaticFeatEntry {
  type: "static";
  changes: FeatChange[];
  /**
   * Non-mechanical reminders for a feat whose real benefit targets something
   * this engine doesn't put on the PC's own derived sheet — most commonly a
   * summoned creature, an eidolon/companion/familiar for a brief window, or a
   * spell-casting-time/list change (e.g. Augment Summoning's +4 Str/+4 Con to
   * summoned creatures, Sacred Summons' standard-action cast). Mirrors
   * `AlchemistDiscoveryDef.contextNotes` (`alchemist-discoveries.ts`) exactly:
   * these are read directly by the UI (see `apps/web/src/model/feats.ts`'s
   * `featContextNotes`) and never flow through `collect.ts`/`compute()` — a
   * feat with `changes: []` and only `contextNotes` contributes nothing to
   * the derived sheet, by construction, so there's no risk of inventing a
   * number for an off-sheet target. Absent for the overwhelming majority of
   * entries (a real Change is preferred whenever one honestly applies).
   */
  contextNotes?: ContextNote[];
  /**
   * Fixed class-skill grants — for a feat whose text says a named skill "is
   * always a class skill for you" (Noble Scion's Knowledge [nobility], Street
   * Smarts' Knowledge [local], ...). Unioned into `compute()`'s classSkillSet
   * so the +3 trained bonus lands; distinct from `bonus-class-skills.ts`,
   * which handles PLAYER-CHOSEN class-skill picks with level-driven counts.
   */
  classSkills?: readonly string[];
}

/**
 * A single named option in a fixed choice list carried directly on a
 * `ChoiceFeatEntry` (the `"options"` axis below) — reuses `PickChoice`'s
 * option element shape verbatim (`rage-powers.ts`) so a Pick-choice consumer
 * and a feat-choice consumer never drift on what an "option" looks like.
 */
export type FeatChoiceOption = PickChoice["options"][number];

/**
 * The five energy types PF1 feats commonly offer a resistance/save pick from
 * (acid, cold, electricity, fire, sonic) — the `"energy"` choice axis's fixed
 * vocabulary. A feat whose text enumerates a NARROWER subset (e.g. "acid,
 * cold, electricity, or fire" with no sonic) uses `"options"` with its own
 * list instead, rather than this shared constant, so the picker never offers
 * a type the feat doesn't actually grant.
 */
export const ENERGY_TYPES: readonly FeatChoiceOption[] = [
  { id: "acid", label: "Acid" },
  { id: "cold", label: "Cold" },
  { id: "electricity", label: "Electricity" },
  { id: "fire", label: "Fire" },
  { id: "sonic", label: "Sonic" },
];

/**
 * A feat that requires a player selection before it has mechanical effect.
 * `choice.type` drives the UI picker:
 *   - "skill" → the full skill list.
 *   - "weapon" → the character's own weapon groups.
 *   - "school" → the eight schools of magic, `spell-dcs.ts`'s `SPELL_SCHOOLS`.
 *   - "options" → a fixed named-option list the entry itself carries (e.g.
 *     Angelic Flesh's Brazen/Golden/Silver/Steel).
 *   - "energy" → {@link ENERGY_TYPES}.
 * `build(choiceId)` produces the changes to emit once a choice is stored in
 * `doc.build.featChoices[featId]`.
 */
export type ChoiceFeatEntry = {
  type: "choice";
  /** Produces the typed changes for the given player choice id. */
  build(choiceId: string): FeatChange[];
} & (
  | {
      choice: { type: "skill" | "weapon" | "school" | "energy"; label: string };
    }
  | { choice: { type: "options"; label: string; options: readonly FeatChoiceOption[] } }
);

/**
 * A situational feat effect for the saved-rolls UI (attack/damage tweaks that
 * only apply under a condition the player judges at the table — range, full
 * attack, grip). These are NEVER emitted by `collect.ts` / `compute()`: they
 * are surfaced only through the separate {@link SITUATIONAL_FEAT_EFFECTS} map
 * and folded in by `apps/web/src/model/savedRolls.ts` at resolve time, never
 * as unconditional `Change`s. Keeping the map separate (rather than adding a
 * third case to `FEAT_EFFECTS`) makes it structurally impossible for one of
 * these to leak into the always-on derived sheet.
 */
export interface SituationalFeatEffect {
  /** Delta applied to every attack in the sequence. */
  attack?: number;
  /** Delta applied to the damage bonus. */
  damage?: number;
  /**
   * True when only HALF this `damage` bonus applies to an off-hand attack —
   * Power Attack and its light-weapon analog Piranha Strike say so explicitly
   * (PF1 CRB p. 131). Only consulted for the off-hand line of a two-weapon
   * roll; the primary hand always gets the full `damage`.
   */
  damageHalvedOffHand?: boolean;
  /** Extra attack entries at the (adjusted) highest bonus. */
  extraAttacks?: number;
  /**
   * Dodge-type AC delta — e.g. Combat Expertise's attack-for-AC trade.
   * Display-only: unlike `attack`/`damage`, this never folds into a saved
   * roll's number (AC isn't itself a saved-roll source), so
   * `apps/web/src/model/savedRolls.ts` only ever surfaces it as a formatted
   * note (`foldAttachments`), the same "player judges applicability, chip is a
   * reminder" posture as `note` below.
   */
  acDelta?: number;
  /** At-table reminder, e.g. "within 30 ft". */
  note?: string;
}

export interface SituationalFeatEntry {
  type: "situational";
  /** Which saved-roll sources this sensibly attaches to (picker filter, not enforcement). */
  appliesTo: "melee" | "ranged" | "any";
  /** Variant selector, e.g. Power Attack grip. When present the UI renders a small select. */
  options?: { id: string; label: string }[];
  effect(ctx: { bab: number }, option?: string): SituationalFeatEffect;
}

export type FeatEntry = StaticFeatEntry | ChoiceFeatEntry | SituationalFeatEntry;

/** Build a `StaticFeatEntry.contextNotes` entry. Mirrors `alchemist-discoveries.ts`'s local `note` helper. */
const note = (text: string): ContextNote => ({ target: "allChecks", text });

/**
 * Normalize a feat name to a stable slug for use as a map key.
 * e.g. "Improved Initiative" → "improved-initiative"
 *      "Iron Will"           → "iron-will"
 */
export function featNameSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * The character's own feats, normalized to name slugs — `doc.build.feats`
 * PLUS `doc.build.extraFeats` (repeatable-feat instances), resolved through
 * `refData.feats` and slugged via `featNameSlug`. One entry per feat
 * OCCURRENCE (a repeatable feat taken twice yields its slug twice), matching
 * `resources.ts`'s `collectFeatPoolBonuses`, which relies on this shared
 * iteration rather than re-deriving it; a caller that only needs
 * presence/absence (e.g. `grit-panache-spends.ts`'s feat-gated deeds) wraps
 * the result in a `Set`.
 */
export function characterFeatSlugs(doc: CharacterDoc, refData: RefData): string[] {
  const featIds = [
    ...(doc.build.feats ?? []),
    ...(doc.build.extraFeats ?? []).map((e) => e.featId),
  ];
  const slugs: string[] = [];
  for (const featId of featIds) {
    const feat = refData.feats[featId];
    if (feat) slugs.push(featNameSlug(feat.name));
  }
  return slugs;
}

/**
 * The Improved half of the Improved/Greater maneuver-feat family — see the
 * "Combat maneuver feats" section of `FEAT_EFFECTS` below for the shape this
 * encodes. `key` must name a `MANEUVER_CATEGORIES` (maneuver-categories.ts) key.
 */
function improvedManeuver(key: string): FeatChange[] {
  return [
    { target: "cmb", type: "untyped", formula: "2", maneuverCategories: [key] },
    { target: "cmd", type: "untyped", formula: "2", maneuverCategories: [key] },
  ];
}

/** The Greater half of the same family: CMB-only, no CMD line in any of the ten. */
function greaterManeuver(key: string): FeatChange[] {
  return [{ target: "cmb", type: "untyped", formula: "2", maneuverCategories: [key] }];
}

/**
 * A benefit that applies only during one of the named combat actions, naming
 * both the dedicated toggle tag and the vendored reference buff the pinned
 * data still ships for the same action, so an older saved buff gates the same
 * way. `stances` must be non-empty: an empty gate would match nothing.
 */
function stanceGate(stances: readonly CombatStanceId[]): BuffGate {
  const referenceBuffIds: Partial<Record<CombatStanceId, string>> =
    COMBAT_STANCE_REFERENCE_BUFF_IDS;
  const buffIds = stances
    .map((id) => referenceBuffIds[id])
    .filter((id): id is string => id !== undefined);
  return { ...(buffIds.length > 0 ? { buffIds } : {}), effectTags: [...stances] };
}

/**
 * A style feat's benefit gate. Every style feat's stance is a swift action the
 * player declares, so its numbers hang off the `combatStyle:<slug>` toggle the
 * Stances panel writes and NOTHING applies from owning the feat alone.
 *
 * `stances`, when given, narrows the benefit further to those combat actions
 * (see {@link stanceGate}).
 */
function styleGate(slug: string, stances: readonly CombatStanceId[] = []): BuffGate {
  return {
    ...(stances.length > 0 ? stanceGate(stances) : {}),
    requiredEffectTags: [combatStyleEffectTag(slug)],
  };
}

/** Every change in `changes`, gated on the style's stance (and optional actions). */
function styleEffect(
  slug: string,
  changes: readonly Omit<FeatChange, "activeWhenBuff">[],
  stances: readonly CombatStanceId[] = [],
): StaticFeatEntry {
  const gate = styleGate(slug, stances);
  return { type: "static", changes: changes.map((ch) => ({ ...ch, activeWhenBuff: gate })) };
}

/**
 * Style feats whose printed benefit is a flat number the sheet can carry.
 *
 * Scope rule, matching `feat-effects-extracted-community.ts`'s own: only a
 * clause prefixed "while using this style" belongs here, because only those
 * are stance-gated. An unprefixed benefit sentence in a style feat applies
 * unconditionally and belongs in that unconditional table instead (Snake
 * Style's Sense Motive bonus, Monkey Style's Acrobatics bonus), unless it
 * names a combat action of its own, in which case it gates on that action
 * alone (Crane Style's fighting-defensively penalty).
 *
 * A style whose stance benefit carries a SECOND condition the sheet can't see
 * is left out rather than over-applied: Deadhand Style and Djinni Style both
 * gate on a pool still having points, and Bulette Charge Style's bonus varies
 * with worn armor. A benefit restricted to one weapon is also left out, since
 * an attack or damage change reaches every weapon on the sheet: Aldori,
 * Startoss, Stick-Fighting, Slipslinger, Swordplay. The gear conditions that
 * DO appear below (a free hand, a worn gauntlet, a shield) only ever scope a
 * whole-character number, so entering the stance is the player's declaration
 * that they hold it.
 */
const STYLE_FEAT_EFFECTS: Readonly<Record<string, StaticFeatEntry>> = {
  // Blood Frenzy Style: "While you are using Blood Frenzy Style, you gain a +2
  // bonus to your Strength and Constitution, and you take a -2 penalty to AC."
  // Printed as a plain bonus with no type, so untyped. The immediate-action
  // entry condition governs when the stance may be entered, not what it does.
  "blood-frenzy-style": styleEffect("blood-frenzy-style", [
    { target: "str", type: "untyped", formula: "2" },
    { target: "con", type: "untyped", formula: "2" },
    { target: "ac", type: "untyped", formula: "-2" },
  ]),

  // Crane Style (Ultimate Combat p. 93): "You take only a -2 penalty on attack
  // rolls for fighting defensively" carries no "while using this style", so it
  // applies whenever you fight defensively. The extra +1 dodge AC needs the
  // stance AND fighting defensively or total defense.
  "crane-style": {
    type: "static",
    changes: [
      {
        target: "attack",
        type: "untyped",
        formula: "2",
        activeWhenBuff: stanceGate(["combatStance:fightingDefensively"]),
      },
      {
        target: "ac",
        type: "dodge",
        formula: "1",
        activeWhenBuff: styleGate("crane-style", [
          "combatStance:fightingDefensively",
          "combatStance:totalDefense",
        ]),
      },
    ],
  },

  // Demonic Style: "when you use the charge action, the bonus on your attack
  // roll increases by 1 and you deal 2 additional points of damage with melee
  // attacks made as part of the charge." The charge's own +2 becomes +3, so
  // this is the +1 on top, melee-only on both lines.
  "demonic-style": styleEffect(
    "demonic-style",
    [
      { target: "mattack", type: "untyped", formula: "1" },
      { target: "mwdamage", type: "untyped", formula: "2" },
    ],
    ["combatStance:charge"],
  ),

  // Dragon Style: "+2 bonus on saving throws against sleep effects, paralysis
  // effects, and stunning effects." Scoped to those three save categories, so
  // it feeds the conditional save lines rather than the headline totals. The
  // difficult-terrain and 1-1/2 Str unarmed damage clauses have no target.
  "dragon-style": styleEffect("dragon-style", [
    {
      target: "allSavingThrows",
      type: "untyped",
      formula: "2",
      saveCategories: ["sleep", "paralysis", "stun"],
    },
  ]),

  // Janni Style: "you take only a -1 penalty to AC for charging", so the
  // charge action's own -2 gets +1 back. Untyped, which is also what carries
  // it through to CMD alongside the penalty it offsets. The flanking clause
  // reduces an opponent's bonus, which is not a modifier on this sheet.
  "janni-style": styleEffect(
    "janni-style",
    [{ target: "ac", type: "untyped", formula: "1" }],
    ["combatStance:charge"],
  ),

  // Shield Gauntlet Style: "+1 shield bonus to AC" while a gauntlet is worn on
  // the off hand and that hand holds nothing else. A real shield bonus, so it
  // competes highest-wins with a carried shield rather than stacking.
  "shield-gauntlet-style": styleEffect("shield-gauntlet-style", [
    { target: "sac", type: "untyped", formula: "1" },
  ]),

  // Shielded Staff Style: attacks with the shielded staff "take a -1 penalty",
  // and wielding it two-handed grants "+2 shield bonus to your AC (regardless
  // of the shield or buckler's enhancement bonus)" - hence a flat 2, not the
  // attached shield's own value.
  "shielded-staff-style": styleEffect("shielded-staff-style", [
    { target: "attack", type: "untyped", formula: "-1" },
    { target: "sac", type: "untyped", formula: "2" },
  ]),

  // Sisterhood Style: "+1 bonus on Reflex and Will saving throws" while
  // wielding a longsword and a light or heavy shield. The teamwork-feat
  // sharing clause targets an ally.
  "sisterhood-style": styleEffect("sisterhood-style", [
    { target: "ref", type: "untyped", formula: "1" },
    { target: "will", type: "untyped", formula: "1" },
  ]),

  // Snapping Turtle Style: "+1 shield bonus to AC" with at least one hand
  // free. Same shield-type competition as Shield Gauntlet Style above.
  "snapping-turtle-style": styleEffect("snapping-turtle-style", [
    { target: "sac", type: "untyped", formula: "1" },
  ]),

  // Swift Iron Style: "you treat the armor check penalty of your armor as if
  // it were 1 less, and the maximum Dexterity bonus to AC as if it were 1
  // higher." The same two targets armor training uses, which is how the
  // printed "These benefits stack with armor training" falls out for free.
  "swift-iron-style": styleEffect("swift-iron-style", [
    { target: "acpA", type: "untyped", formula: "1" },
    { target: "mDexA", type: "untyped", formula: "1" },
  ]),

  // Tiger Style: "+2 bonus to your CMD against bull rush, overrun, and trip
  // maneuvers." Maneuver-scoped, so it feeds those conditional CMD lines only.
  // The slashing unarmed damage and bleed-on-crit clauses have no target.
  "tiger-style": styleEffect("tiger-style", [
    {
      target: "cmd",
      type: "untyped",
      formula: "2",
      maneuverCategories: ["bullRush", "overrun", "trip"],
    },
  ]),
};

/**
 * Feat effects, keyed by name slug. Entries are either always-on (static) or
 * choice-based (player picks a target, engine emits changes after selection).
 */
export const FEAT_EFFECTS: Readonly<Record<string, FeatEntry>> = {
  // ── Static feats ───────────────────────────────────────────────────────────

  ...STYLE_FEAT_EFFECTS,

  // Crane Wing (Ultimate Combat p. 93): "When fighting defensively with at
  // least one hand free, you gain a +4 dodge bonus to AC against melee
  // attacks." No style requirement in the text. Entering the action is the
  // player's declaration of the free hand. Losing the bonus after a near miss
  // and the total-defense deflection are table calls.
  "crane-wing": {
    type: "static",
    changes: [
      {
        target: "ac",
        type: "dodge",
        formula: "4",
        acCategories: ["melee"],
        activeWhenBuff: stanceGate(["combatStance:fightingDefensively"]),
      },
    ],
  },

  // Crane Riposte (Ultimate Combat p. 93): "You take only a -1 penalty on
  // attack rolls for fighting defensively." Crane Style is a hard
  // prerequisite and its own entry already takes the -4 to -2, so this is the
  // last point back.
  "crane-riposte": {
    type: "static",
    changes: [
      {
        target: "attack",
        type: "untyped",
        formula: "1",
        activeWhenBuff: stanceGate(["combatStance:fightingDefensively"]),
      },
    ],
  },

  // Toughness: +3 HP; +1 per HD beyond 3 (PF1 CRB p. 135).
  // Formula: max(3, @attributes.hd.total) → 3 at HD ≤ 3, then equals HD thereafter.
  toughness: {
    type: "static",
    changes: [{ target: "hp", type: "untyped", formula: "max(3, @attributes.hd.total)" }],
  },

  // Iron Will: +2 bonus on Will saving throws (PF1 CRB p. 127). Untyped = stacks.
  "iron-will": {
    type: "static",
    changes: [{ target: "will", type: "untyped", formula: "2" }],
  },

  // Lightning Reflexes: +2 bonus on Reflex saving throws (PF1 CRB p. 129). Untyped.
  "lightning-reflexes": {
    type: "static",
    changes: [{ target: "ref", type: "untyped", formula: "2" }],
  },

  // Great Fortitude: +2 bonus on Fortitude saving throws (PF1 CRB p. 124). Untyped.
  "great-fortitude": {
    type: "static",
    changes: [{ target: "fort", type: "untyped", formula: "2" }],
  },

  // Dodge: +1 dodge bonus to AC (PF1 CRB p. 122). Dodge type stacks with all other
  // dodge bonuses per the stacking engine (stacking.ts: STACKING_TYPES includes "dodge").
  dodge: {
    type: "static",
    changes: [{ target: "ac", type: "dodge", formula: "1" }],
  },

  // Improved Initiative: +4 bonus on initiative checks (PF1 CRB p. 127). Untyped.
  "improved-initiative": {
    type: "static",
    changes: [{ target: "init", type: "untyped", formula: "4" }],
  },

  // Alertness: +2 bonus on Perception (skill.per) and Sense Motive (skill.sen)
  // (PF1 CRB p. 118). Skill targets are supported via "skill.*" in computeSkills.
  alertness: {
    type: "static",
    changes: [
      { target: "skill.per", type: "untyped", formula: "2" },
      { target: "skill.sen", type: "untyped", formula: "2" },
    ],
  },

  // Breadth of Experience (PZO1115 p. 151): "+2 bonus on all Knowledge and
  // Profession skill checks." Unconditional and untyped; skill.knowledge fans
  // out to every Knowledge subskill (the Bardic Knowledge idiom) and skill.pro
  // fans out to every Profession instance the character has, per the same
  // parameterized-prefix routing in compute.ts. The "can make checks with
  // those skills untrained" clause has no Change-shaped target and stays prose.
  "breadth-of-experience": {
    type: "static",
    changes: [
      { target: "skill.knowledge", type: "untyped", formula: "2" },
      { target: "skill.pro", type: "untyped", formula: "2" },
    ],
  },

  // ── Combat maneuver feats (Improved/Greater X family) ───────────────────────
  //
  // The Improved half of each pair (CRB p. 131 for Bull Rush/Disarm/Grapple/
  // Overrun/Sunder/Trip; Ultimate Combat for Dirty Trick/Drag/Reposition/Steal)
  // is identical in shape across all ten maneuvers: "+2 bonus on checks made to
  // <maneuver> a foe. You also receive a +2 bonus to your Combat Maneuver
  // Defense whenever an opponent tries to <maneuver> you." Neither clause names
  // a bonus type, so both are untyped (stack with everything, including each
  // other's Greater half). The "no attack of opportunity" clause and the
  // optional stamina-pool Combat Trick variant (Pathfinder Unchained; stamina
  // isn't modeled anywhere in this engine) stay prose.
  //
  // The Greater half (APG for the CRB six, Ultimate Combat for the other four)
  // adds only a CMB-side +2 — none of the ten mentions a CMD line — and each
  // one's text explicitly says it "stacks with the bonus granted by Improved
  // X", confirming the untyped-sums-by-default read rather than asking for a
  // distinct type. The follow-up rider each Greater feat grants (extra AoOs,
  // sunder bleed-through, and so on) has no engine target and stays prose.
  "improved-bull-rush": { type: "static", changes: improvedManeuver("bullRush") },
  "improved-dirty-trick": { type: "static", changes: improvedManeuver("dirtyTrick") },
  "improved-disarm": { type: "static", changes: improvedManeuver("disarm") },
  "improved-drag": { type: "static", changes: improvedManeuver("drag") },
  "improved-grapple": { type: "static", changes: improvedManeuver("grapple") },
  "improved-overrun": { type: "static", changes: improvedManeuver("overrun") },
  "improved-reposition": { type: "static", changes: improvedManeuver("reposition") },
  "improved-steal": { type: "static", changes: improvedManeuver("steal") },
  "improved-sunder": { type: "static", changes: improvedManeuver("sunder") },

  // Combat Casting: +4 on concentration checks to cast defensively or while
  // grappled (PF1 CRB p. 119). Scoped, so it never reaches the headline total.
  "combat-casting": {
    type: "static",
    changes: [{ target: "concentration.defensive", type: "untyped", formula: "4" }],
  },
  "improved-trip": { type: "static", changes: improvedManeuver("trip") },
  "greater-bull-rush": { type: "static", changes: greaterManeuver("bullRush") },
  "greater-dirty-trick": { type: "static", changes: greaterManeuver("dirtyTrick") },
  "greater-disarm": { type: "static", changes: greaterManeuver("disarm") },
  "greater-drag": { type: "static", changes: greaterManeuver("drag") },
  "greater-grapple": { type: "static", changes: greaterManeuver("grapple") },
  "greater-overrun": { type: "static", changes: greaterManeuver("overrun") },
  "greater-reposition": { type: "static", changes: greaterManeuver("reposition") },
  "greater-steal": { type: "static", changes: greaterManeuver("steal") },
  "greater-sunder": { type: "static", changes: greaterManeuver("sunder") },
  "greater-trip": { type: "static", changes: greaterManeuver("trip") },

  // ── Enemy-facing ability DC feats ────────────────────────────────────────
  //
  // Land on `abilityDC.<family>` (ability-dcs.ts's seven-family vocabulary:
  // hex/channel/bomb/cruelty/mesmeristTrick/stunningFist/quiveringPalm).
  // None of the three below name a bonus type, so all are untyped.

  // Improved Channel (PZO1110 p.115/126): "Add 2 to the DC of saving throws
  // made to resist the effects of your channel energy ability."
  "improved-channel": {
    type: "static",
    changes: [{ target: "abilityDC.channel", type: "untyped", formula: "2" }],
  },

  // Stunning Fist Adept (community pack): "Add +1 to the saving throw DC
  // against your Stunning Fist attacks." The feat text adds that this bonus
  // "does not stack with feats that grant you bonuses to the DC for saving
  // throws against your Stunning Fist attacks, such as Mantis Style" — a
  // same-target non-stacking rule the plain untyped bucket can't express,
  // but harmless today: Mantis Style's DC clause stays unpromoted/prose
  // (feat-classification-community.ts), so no other abilityDC.stunningFist
  // source exists to double up against.
  "stunning-fist-adept": {
    type: "static",
    changes: [{ target: "abilityDC.stunningFist", type: "untyped", formula: "1" }],
  },

  // Quivering Palm Adept (community pack): "Add +2 to the saving throw DC
  // against your quivering palm attacks." Prereq is the Quivering Palm class
  // feature itself, so this only ever lands on a chained monk 15+ — the only
  // build ability-dcs.ts emits a quiveringPalm DC line for; on anyone else
  // the modifier is collected but has no line to land on, which is correct.
  "quivering-palm-adept": {
    type: "static",
    changes: [{ target: "abilityDC.quiveringPalm", type: "untyped", formula: "2" }],
  },

  // ── Caster-level check feats ─────────────────────────────────────────────
  //
  // Land on `clCheck.sr` (spell-dcs.ts): a bonus on the d20 + CL check to
  // overcome spell resistance, never on caster level itself. Both feats'
  // texts say the bonuses stack with each other, which the untyped bucket
  // gets right.

  // Spell Penetration (PF1 CRB p. 134): "+2 bonus on caster level checks
  // (1d20 + caster level) made to overcome a creature's spell resistance."
  "spell-penetration": {
    type: "static",
    changes: [{ target: "clCheck.sr", type: "untyped", formula: "2" }],
  },

  // Greater Spell Penetration (PF1 CRB p. 125): "+2 bonus on caster level
  // checks ... to overcome a creature's spell resistance. This bonus stacks
  // with the one from Spell Penetration."
  "greater-spell-penetration": {
    type: "static",
    changes: [{ target: "clCheck.sr", type: "untyped", formula: "2" }],
  },

  // Dispel Focus (community pack): "Whenever you attempt a dispel check
  // based on your caster level, you gain a +2 bonus on the check." No bonus
  // type named, so untyped; lands on `clCheck.dispel` (spell-dcs.ts).
  "dispel-focus": {
    type: "static",
    changes: [{ target: "clCheck.dispel", type: "untyped", formula: "2" }],
  },

  // Greater Dispel Focus (community pack): "Whenever you attempt a dispel
  // check based on your caster level, you gain a +2 bonus to the check. This
  // stacks with the bonus from Dispel Focus." Untyped, same as Dispel Focus.
  "greater-dispel-focus": {
    type: "static",
    changes: [{ target: "clCheck.dispel", type: "untyped", formula: "2" }],
  },

  // Elven Spirit (community pack): "You possess the elven magic racial trait
  // of the elves, granting you a +2 racial bonus on caster level checks made
  // to overcome spell resistance." The feat's own Spellcraft bonus is scoped
  // to identify checks only (situational, not wired) and the "alternatively
  // gain a different racial trait" clause is an unmodeled choice axis; the
  // default elven-magic grant itself is unconditional.
  "elven-spirit": {
    type: "static",
    changes: [{ target: "clCheck.sr", type: "racial", formula: "2" }],
  },

  // ── Choice feats ───────────────────────────────────────────────────────────

  // Skill Focus: +3 competence bonus on the chosen skill (PF1 CRB p. 134).
  // If the character has 10+ ranks in the chosen skill the bonus increases to +6.
  // Formula uses the rollData path @skills.<id>.rank (see rolldata.ts). Missing
  // rank entries resolve to 0, so an unchosen/unranked skill safely returns +3.
  "skill-focus": {
    type: "choice",
    choice: { type: "skill", label: "Skill" },
    build(choiceId: string): FeatChange[] {
      return [
        {
          target: `skill.${choiceId}`,
          type: "untyped",
          formula: `if(gte(@skills.${choiceId}.rank, 10), 6, 3)`,
        },
      ];
    },
  },

  // Spell Focus: +1 to the save DC of spells of the chosen school (PF1 CRB
  // p. 134). The choiceId is a SPELL_SCHOOLS key ("evocation", ...) — the
  // same ids the web's school picker has stored in `featChoices` since the
  // choice was display-only, so existing docs light up without migration.
  // Repeatable (one school per instance); untyped, so a second school's
  // instance and Greater Spell Focus all stack per the feat texts.
  "spell-focus": {
    type: "choice",
    choice: { type: "school", label: "School" },
    build(choiceId: string): FeatChange[] {
      return [{ target: `spellDC.${choiceId}`, type: "untyped", formula: "1" }];
    },
  },

  // Greater Spell Focus (PF1 CRB p. 125): "+1 to the DC for all saving
  // throws against spells from the school of magic you select. This bonus
  // stacks with the bonus from Spell Focus."
  "greater-spell-focus": {
    type: "choice",
    choice: { type: "school", label: "School" },
    build(choiceId: string): FeatChange[] {
      return [{ target: `spellDC.${choiceId}`, type: "untyped", formula: "1" }];
    },
  },

  // Weapon Focus: +1 untyped attack bonus with the chosen weapon type (PF1 CRB p. 136).
  // The target `attack.weapon.<group>` is consumed by computeWeaponAttacks in compute.ts,
  // which runs forTarget for the weapon's group when building each per-weapon attack line.
  "weapon-focus": {
    type: "choice",
    choice: { type: "weapon", label: "Weapon Type" },
    build(choiceId: string): FeatChange[] {
      return [{ target: `attack.weapon.${choiceId}`, type: "untyped", formula: "1" }];
    },
  },

  // Weapon Specialization: +2 untyped damage bonus with the chosen weapon type (PF1 CRB p. 137).
  // NOTE: Requires Fighter 4 — not hard-enforced here (soft-prereq policy applies).
  // The target `damage.weapon.<group>` is consumed by computeWeaponAttacks in compute.ts.
  "weapon-specialization": {
    type: "choice",
    choice: { type: "weapon", label: "Weapon Type" },
    build(choiceId: string): FeatChange[] {
      return [{ target: `damage.weapon.${choiceId}`, type: "untyped", formula: "2" }];
    },
  },

  // Aspect of the Beast (PF1 APG p. 151): one of four manifestations, chosen
  // once and never changed. Only Wild Instinct has a plain, unconditional
  // Change: "+2 bonus on Initiative checks and a +2 bonus on Survival skill
  // checks." The other three have no target this build(choiceId) can reach:
  //   - Claws of the Beast grants a natural attack, wired separately through
  //     PC_NATURAL_ATTACK_TABLES.feat (pc-natural-attacks/feats.ts), gated on
  //     this same stored choice via requiredChoiceId — not a Change at all.
  //   - Night Senses' benefit depends on which vision tier the character's
  //     BASE RACE innately has (normal/low-light/darkvision), which
  //     build(choiceId) has no doc/refData access to resolve; expressing it
  //     would need new per-race vision-tier lookup machinery.
  //   - Predator's Leap (waiving the running-jump distance prerequisite) has
  //     no jump-distance field on the derived sheet at all.
  // All three stay display-only; the pick itself is still real and stored.
  "aspect-of-the-beast": {
    type: "choice",
    choice: {
      type: "options",
      label: "Manifestation",
      options: [
        { id: "night-senses", label: "Night Senses" },
        { id: "claws-of-the-beast", label: "Claws of the Beast" },
        { id: "predators-leap", label: "Predator's Leap" },
        { id: "wild-instinct", label: "Wild Instinct" },
      ],
    },
    build(choiceId: string): FeatChange[] {
      if (choiceId === "wild-instinct") {
        return [
          { target: "init", type: "untyped", formula: "2" },
          { target: "skill.sur", type: "untyped", formula: "2" },
        ];
      }
      return [];
    },
  },

  // ── Summoning feats (community pf1-content pack) ────────────────────────
  //
  // None of these carry vendored `changes[]` (confirmed for every name-matched
  // "summon" feat against the vendored feats.json). Almost every one of them
  // buffs a SUMMONED CREATURE, an eidolon for a brief window, or the
  // summoning spell's casting time/available creature list — none of which is
  // a PC-sheet stat this engine tracks (this engine only models the PC, its
  // eidolon/companion/familiar, and its buffs — never an ad hoc summon-spell
  // creature). So every entry below is `changes: []` with the concrete
  // numbers spelled out in `contextNotes` — the same "no invented sheet
  // number, an honest reminder instead" posture as `alchemist-discoveries.ts`'s
  // Cognatogen/Wings/Feral Mutagen entries. `note()` mirrors that file's own
  // local helper.
  //
  // "Extra Summons" is the one exception — see FEAT_POOL_EFFECTS below,
  // since it raises an existing class-feature pool's max rather than
  // needing a contextNote.

  // Augment Summoning (PF1 CRB, prereq Spell Focus (conjuration)): every
  // creature summoned by ANY summon spell gets +4 enhancement to Str and Con
  // for the spell's duration.
  "augment-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Every creature you conjure with a summon spell gains a +4 enhancement bonus to Strength and Constitution for the spell's duration.",
      ),
    ],
  },

  // Augment Summoning (Mythic) (prereq Augment Summoning): mythic tiers
  // aren't modeled by this engine at all (no mythic-tier field anywhere on
  // CharacterDoc/DerivedSheet) — display-only, flagged explicitly rather than
  // silently doing nothing.
  "augment-summoning-mythic": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Mythic tier isn't modeled by this engine — summoned creatures count as 1st-tier mythic for interacting with other mythic effects, and their DR (if any) becomes DR/epic. No PC-sheet number to apply.",
      ),
    ],
  },

  // Superior Summoning (prereq Augment Summoning, CL 3rd): +1 creature
  // whenever a summoning spell conjures more than one.
  "superior-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Each time a summoning spell you cast conjures more than one creature, add one more to the total number summoned.",
      ),
    ],
  },

  // Sacred Summons (prereq an Aura class feature + ability to cast summon
  // monster): cast summon monster as a standard action instead of 1 round
  // when the summoned creatures' alignment subtype matches your aura.
  "sacred-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Cast summon monster as a standard action (instead of 1 round) when every creature summoned has an alignment subtype matching your aura.",
      ),
    ],
  },

  // Blackfire Summoning (prereq Sacred Summons): a single summoned evil
  // outsider arrives in a blast of blackfire — 2x its CR in damage to
  // adjacent nonevil creatures (Will half, DC = the summon spell's DC); costs
  // a spell slot 1 level higher (waived while using the blackfire pact class
  // feature on a matching outsider type).
  "blackfire-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Summoning a single evil outsider: it arrives in blackfire, dealing 2x its CR in damage to adjacent nonevil creatures (Will half, DC = the summon spell's save DC). Uses a spell slot 1 level higher (waived for a blackfire pact's chosen outsider type).",
      ),
    ],
  },

  // Summon Good Monster (prereq Good alignment): unlocks a good-aligned
  // summon monster list; creatures summoned from it gain Diehard (standard
  // list summons don't).
  "summon-good-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds a good-aligned creature list to summon monster; creatures summoned from that list gain the Diehard feat (standard-list summons don't).",
      ),
    ],
  },

  // Summon Evil Monster (prereq Evil alignment): unlocks an evil-aligned
  // summon monster list, cast as a standard action; the summoned creature
  // can't act until your next turn but isn't flat-footed and can still take
  // AoOs.
  "summon-evil-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds an evil-aligned creature list to summon monster, cast as a standard action; the summoned creature can't act until your next turn (not flat-footed, can still make AoOs). Sacred Summons can apply to a creature from this list whose alignment matches your aura.",
      ),
    ],
  },

  // Summon Neutral Monster (prereq a Neutral alignment): unlocks a
  // neutral-aligned summon monster list + a "counterpoised creature" template
  // option for standard-list summons; either way, the summoned creature gets
  // a +2 resistance bonus on Will saves.
  "summon-neutral-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds a neutral-aligned creature list to summon monster (or apply the counterpoised-creature template to a standard-list summon in place of celestial/fiendish); either way the summoned creature gains a +2 resistance bonus on Will saves.",
      ),
    ],
  },

  // Summon Plant Ally (prereq Knowledge (nature) 1 rank + summon nature's
  // ally): unlocks a list of plant creatures summonable via summon nature's
  // ally I-IX. Pure list-expansion, no numeric rider.
  "summon-plant-ally": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds a list of plant creatures (leshys, assassin vine, treant, jinmenju, ...) summonable via summon nature's ally I-IX.",
      ),
    ],
  },

  // Expanded Summon Monster (prereq ability to cast a summon monster spell):
  // permanently add 2 chosen creatures per spell level (1st-9th) to your
  // summon monster tables; repeatable for +2 more each time.
  "expanded-summon-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds 2 chosen creatures per summon monster spell level (1st-9th) to your summon monster tables, permanently. Repeatable — each additional instance adds 2 more per level.",
      ),
    ],
  },

  // Evolved Summoned Monster (prereq Augment Summoning, Spell Focus
  // (conjuration), ability to cast summon monster I): each summon monster
  // casting grants the (one) summoned creature a 1-point eidolon evolution
  // (not pounce/reach); repeatable, one additional evolution per instance,
  // splittable across multiple summoned creatures.
  "evolved-summoned-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Each summon monster casting grants a 1-point eidolon evolution (not pounce/reach) to the creature summoned (attack/limb-count evolutions require Medium+). Repeatable — each instance adds one more evolution, splittable across multiple summoned creatures.",
      ),
    ],
  },

  // Ferocious Summons (prereq Augment Summoning, Spell Focus (conjuration),
  // half-orc/orc): creatures you summon gain the ferocity universal monster
  // ability (fight while below 0 hp/staggered).
  "ferocious-summons": {
    type: "static",
    changes: [],
    contextNotes: [note("Creatures you summon gain the ferocity universal monster ability.")],
  },

  // Putrid Summons (prereq Spell Focus (conjuration), ability to cast summon
  // monster or summon nature's ally): summon a single creature with the
  // stench universal monster ability instead — sickened for (spell level)
  // rounds; the creature is drawn from the NEXT LOWER summon list.
  "putrid-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Summon a single creature with the stench universal monster ability (sickened for a number of rounds = the spell's level) — drawn from the next lower summon monster/summon nature's ally list than the spell cast.",
      ),
    ],
  },

  // Retributive Summoning (prereq Spell Focus (conjuration) or the
  // counter-summons class feature): countering a summoning spell with dispel
  // magic or your own summon monster immediately summons nonevil creatures
  // as if from a summon monster spell 2 levels lower than the countered one.
  "retributive-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "When you counter a summoning spell with dispel magic or your own summon monster, immediately summon nonevil creatures as if casting summon monster 2 levels lower than the countered spell.",
      ),
    ],
  },

  // Harrowed Summoning (prereq the Harrowed trait/feat): draw 2 harrow cards
  // for a summoning spell — summoned creatures gain +4 enhancement to the
  // ability score(s) matching the drawn suits (+6 if both cards share a
  // suit); the spell's duration doubles/halves on an alignment match/mismatch
  // (unchanged if both occur).
  "harrowed-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Draw 2 harrow cards when casting a summoning spell: summoned creatures gain +4 enhancement to the ability score(s) of the drawn suits (+6 if both cards share a suit). Duration doubles on an alignment match, halves on a mismatch (unchanged if both occur).",
      ),
    ],
  },

  // Sunlight Summons (prereq Spell Focus (conjuration), summon nature's
  // ally): summoned creatures shed light as light, are immune to
  // blinding/dazzling, and their natural weapons count as magic for DR.
  "sunlight-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Creatures you summon shed light as the light spell, are immune to blinding/dazzling effects, and their natural weapons count as magic for overcoming DR.",
      ),
    ],
  },

  // Moonlight Summons (prereq Spell Focus (conjuration), summon nature's
  // ally): summoned creatures shed light as light, are immune to
  // confusion/sleep, and their natural weapons count as silver for DR.
  "moonlight-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Creatures you summon shed light as the light spell, are immune to confusion/sleep effects, and their natural weapons count as silver for overcoming DR.",
      ),
    ],
  },

  // Starlight Summons (prereq Spell Focus (conjuration), summon nature's
  // ally): summoned creatures gain Blind-Fight, +5 Perception/Stealth in dim
  // light or darkness, and their natural weapons count as cold iron for DR.
  "starlight-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Creatures you summon gain the Blind-Fight feat, a +5 bonus on Perception/Stealth checks in dim light or darkness, and their natural weapons count as cold iron for overcoming DR.",
      ),
    ],
  },

  // Scouting Summons (prereq Spell Focus (conjuration), ability to cast
  // magic jar): possess a single summoned creature as magic jar (no
  // receptacle needed); taking damage while possessing it forces a
  // concentration check (DC = damage taken) or ejection; reduced to <=0 hp
  // ejects you and deals 2x the summon spell's level in damage. Uses a spell
  // slot 2 levels higher.
  "scouting-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Possess a single summoned creature as magic jar (no receptacle). Damage to it forces a concentration check (DC = damage taken) or you're ejected; dropping it to 0 hp or lower ejects you and deals damage equal to 2x the summon spell's level. Uses a spell slot 2 levels higher.",
      ),
    ],
  },

  // Proxy Summoning (prereq ability to cast conjuration (summoning) spells,
  // CL 5th): while adjacent to a summoned creature (including an eidolon), a
  // touch spell you cast can be delivered through it, and you + the creature
  // gain the share spells ability for that purpose (doesn't itself qualify
  // you for companion/familiar-only feats).
  "proxy-summoning": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "While adjacent to a creature you summoned (or your eidolon), a touch spell you cast can be carried and delivered by it; you and it gain the share spells ability for this purpose only (doesn't qualify you for feats requiring an animal companion/familiar).",
      ),
    ],
  },

  // Summoner's Call (prereq the Eidolon class feature): summoning your
  // eidolon grants it a +2 enhancement bonus to Str, Dex, or Con for 10
  // minutes after the summoning ritual completes.
  "summoner-s-call": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Whenever you summon your eidolon, it may gain a +2 enhancement bonus to Strength, Dexterity, or Constitution for 10 minutes after the summoning ritual completes.",
      ),
    ],
  },

  // Summon Guardian Spirit (prereq ability to cast summon monster III or
  // summon nature's ally III): a chosen improved-familiar-eligible creature
  // becomes a persistent, nameable summon on your SM III/SNA III list (1
  // min/level duration, unkillable-permanently — a 24h cooldown after it
  // dies while summoned). Subsystem-shaped; no flat number beyond the
  // duration.
  "summon-guardian-spirit": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Apply the guardian spirit template to one improved-familiar-eligible creature; it joins your summon monster III/summon nature's ally III list with a 1 minute/level duration when summoned. It's always the same creature (retains memory); if it dies while summoned it can't be summoned again for 24 hours.",
      ),
    ],
  },

  // Skeleton Summoner (prereq Spell Focus (necromancy), ability to cast
  // summon monster): adds 'human skeleton' to your summon monster I list and
  // 'human skeletal champion' to summon monster III; once/day you may instead
  // summon a skeleton-template version of any creature already on the list
  // for the summon monster spell you're casting.
  "skeleton-summoner": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds 'human skeleton' to your summon monster I list and 'human skeletal champion' to summon monster III. Once per day, casting summon monster may instead summon a skeleton-template version of any creature already on that spell's list.",
      ),
    ],
  },

  // Spider Summoner (prereq drow, ability to cast summon monster or summon
  // nature's ally): adds specific spiders by spell level to both summon
  // lists; summoned spiders' poison/web save DCs increase by +2.
  "spider-summoner": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Adds specific spiders (giant crab spider, giant black widow, ogre spider, giant tarantula, by level) to your summon monster and summon nature's ally lists; summoned spiders' poison and web save DCs increase by +2.",
      ),
    ],
  },

  // Nimble Natural Summons (prereq Augment Summoning, Spell Focus
  // (conjuration), summon nature's ally CL 6th, worshiper of Erastil):
  // creatures you summon with summon nature's ally move through natural
  // undergrowth at full speed, unimpeded.
  "nimble-natural-summons": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Creatures you summon with summon nature's ally move through natural undergrowth (thorns, briars, and similar terrain) at their normal speed, unimpeded (magically-manipulated undergrowth still affects them).",
      ),
    ],
  },

  // Versatile Summon Monster (prereq Knowledge (arcana)/Knowledge (planes) 1
  // rank each): pick 2 templates (Aerial/Aqueous/Chthonic/Dark/Fiery/
  // Primordial); apply one per creature in place of celestial/entropic/
  // fiendish/resolute when casting summon monster. Repeatable, +2 templates
  // each time. Classified `subsystem` in feat-classification.ts (no numeric
  // target) — this contextNote is the "spell out the mechanic" companion to
  // that classification.
  "versatile-summon-monster": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Choose 2 templates (Aerial, Aqueous, Chthonic, Dark, Fiery, or Primordial); when summon monster would apply celestial/entropic/fiendish/resolute, apply one of your chosen templates instead (a different one per creature, if summoning several). Repeatable — each instance adds 2 more templates to choose from.",
      ),
    ],
  },

  // Versatile Summon Nature's Ally (prereq Augment Summoning, Spell Focus
  // (conjuration), Knowledge (nature)/Knowledge (planes) 1 rank each): when
  // summoning animals/humanoids/vermin via summon nature's ally, apply one of
  // 5 templates instead of Augment Summoning's +4 Str/Con (same template for
  // every creature in one casting). Classified `subsystem` in
  // feat-classification.ts; same companion-note posture as Versatile Summon
  // Monster above.
  "versatile-summon-nature-s-ally": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "When summon nature's ally would summon an animal, humanoid, or vermin, you may apply one template (Aerial, Aqueous, Chthonic, Fiery, or Primordial) instead of Augment Summoning's bonus. Every creature summoned by the same casting gets the same template.",
      ),
    ],
  },

  // ── Summon-rider feats: feats found via a description scan for
  // "summon(ed/ing)" that don't have "summon" in their own name, but
  // genuinely modify the caster's own summon-monster/summon-nature's-ally
  // mechanic (or, for the Dimensional Awareness/Banishing Critical/
  // Dimensional Disruption chain and Painful Anchor, an opponent's) with a
  // concrete rider. Excluded from this group: feats whose description only
  // mentions a summoned creature in passing as an example (Cunning
  // Caster/Subtle Devices's "obvious effect" concealment checks), or that
  // touch an unrelated mechanic entirely (Tattoo Attunement/Conversion/
  // Transformation, Damned, Ancient Tradition, Blood Drinker, Blood
  // Vengeance, Expanded Studies, Companion Figurine, Beast Rider, Planar
  // Infusion, Esoteric Conjuration, Enemy Cult, Atheist Abjurations,
  // Improved Planar Mentor, Spirit Symbiosis, Spontaneous Nature's Ally,
  // Planar Preservationist, Planar Sensitivity, Triton Portal) — none of
  // those change what summon monster/summon nature's ally itself does.

  // Spiritualist's Call (prereq the Phantom class feature): the spiritualist
  // analog of Summoner's Call above — same +2/10-minutes shape, targeting
  // the phantom's Str, Dex, or Cha instead of the eidolon's Str, Dex, or Con.
  "spiritualist-s-call": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Whenever you summon your phantom, it may gain a +2 enhancement bonus to Strength, Dexterity, or Charisma for 10 minutes after the summoning ritual completes.",
      ),
    ],
  },

  // Fire Music (prereq Spellcraft 5 ranks, bard spells + an arcane fire
  // spell from another class): casting summon monster as a bard spell can
  // give the summoned creature a fiery appearance — fire resistance 5 and
  // +1 fire damage on its natural attacks (no effect if it already has the
  // fire subtype).
  "fire-music": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Casting summon monster as a bard spell, you may give the summoned creature a fiery appearance: fire resistance 5 and +1 fire damage on its natural attacks (no effect if it already has the fire subtype).",
      ),
    ],
  },

  // Fire Music (Mythic) (prereq Fire Music): the fiery-summon rider's fire
  // resistance improves to +5 more (10 total) and its natural-attack bonus
  // becomes 1d4 fire instead of +1. Mythic tier itself isn't modeled (see
  // Augment Summoning (Mythic) above), but this rider's own numbers are
  // plain and worth surfacing regardless.
  "fire-music-mythic": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Fire Music's fiery summoned creature instead gains fire resistance 10 total and 1d4 fire damage (instead of +1) on its natural attacks; the fire damage it deals also ignores resistance up to your mythic tier (mythic tier itself isn't tracked by this engine).",
      ),
    ],
  },

  // Profane Studies (prereq Int 13, Knowledge (planes) 4 ranks, ability to
  // cast a summon monster spell): summoning an evil outsider with summon
  // monster treats your caster level as 2 higher for the spell's DURATION
  // only (not other CL-dependent effects of the spell).
  "profane-studies": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Casting summon monster to summon an evil outsider: treat your caster level as 2 higher for determining the spell's duration only.",
      ),
    ],
  },

  // Ally Caller (prereq Triton, summon nature's ally II spell-like ability,
  // character level 3rd): +2 uses/day of the Triton's racial summon nature's
  // ally II SLA. No engine-modeled pool exists for a racial SLA like this
  // (deriveResourcePools only reads granted CLASS features' uses.maxFormula)
  // — display-only, same posture as several alchemist discoveries with no
  // pool to hook into.
  "ally-caller": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "+2 uses/day of the Triton racial summon nature's ally II spell-like ability. Repeatable — each instance adds 2 more. Not wired as a tracked resource pool here (no racial-SLA pool exists in this engine); track manually.",
      ),
    ],
  },

  // Aquatic Squires (prereq Triton, summon nature's ally II spell-like
  // ability, character level 5th): the Triton's racial SNA II SLA duration
  // becomes 1 minute/level (normally 1 round/level). Same "no racial-SLA pool
  // to hook into" posture as Ally Caller above.
  "aquatic-squires": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "The Triton racial summon nature's ally II spell-like ability's duration becomes 1 minute/level (normally 1 round/level).",
      ),
    ],
  },

  // Dimensional Awareness (prereq Arcane Strike or Disruptive, Combat
  // Reflexes, Spellcraft 8 ranks, an arcane pool class feature): an attack of
  // opportunity against a creature materializing (via summon/calling) in a
  // square you threaten — normally impossible — with a +2 circumstance bonus
  // if you identified the summoning spell via Spellcraft.
  "dimensional-awareness": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "You may make an attack of opportunity against a creature summoned or called into a square you threaten (normally impossible), gaining a +2 circumstance bonus on that attack if you identified the summoning spell via Spellcraft.",
      ),
    ],
  },

  // Banishing Critical (prereq Arcane Strike or Disruptive, Spellcraft 8
  // ranks, an arcane pool class feature): confirming a crit (via Arcane
  // Strike or an arcane-pool-enhanced weapon) against a summoned creature you
  // identified forces a Will save (DC = 10 + 1/2 character level + Int mod)
  // or the target is banished home as dismissal.
  "banishing-critical": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Confirming a critical hit (using Arcane Strike or a weapon enhanced by your arcane pool) against a summoned creature you identified via Spellcraft: it must succeed at a Will save (DC = 10 + 1/2 character level + Int modifier) or be sent home as dismissal.",
      ),
    ],
  },

  // Dimensional Disruption (prereq Arcane Strike or Disruptive, Banishing
  // Critical, Combat Reflexes, Dimensional Awareness, Spellcraft 8 ranks, an
  // arcane pool class feature): using Dimensional Awareness's AoO, spend an
  // immediate action + a Spellcraft check (DC = 15 + creature's CR [min 1] +
  // the summoning spell's level) to banish the creature before it acts.
  "dimensional-disruption": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "Using Dimensional Awareness's attack of opportunity against a materializing creature, spend an immediate action and succeed at a Spellcraft check (DC = 15 + the creature's CR [minimum 1] + the summoning spell's level) to send it home before it acts.",
      ),
    ],
  },

  // Painful Anchor (prereq the Anchoring Aura class feature): an evil
  // outsider that's summoned, called, or planar-teleports within your aura
  // takes 4d8 + Cha mod damage (unresisted by DR/energy immunity/resistance
  // — it's holy power), Will half (DC = your aura's/anchoring class
  // feature's normal save DC — see that class feature for the exact DC
  // formula, not duplicated here).
  "painful-anchor": {
    type: "static",
    changes: [],
    contextNotes: [
      note(
        "An evil outsider that summons, calls, or plane-shifts within your anchoring aura takes 4d8 + your Charisma modifier damage (holy power — bypasses DR, energy immunity, and energy resistance); Will half.",
      ),
    ],
  },
};

/**
 * Feats that raise the maximum of a class-feature-derived resource pool
 * (Rage rounds/day, Ki pool, Arcane Reservoir, …). Kept OUT of `FEAT_EFFECTS`
 * because pools aren't part of the typed-stacking `Change` pipeline
 * (`collect.ts` / `evalChange`) — they're a flat maximum read by
 * `deriveResourcePools` (`resources.ts`) off a class feature's `uses.maxFormula`.
 * `featureTag` matches `RefData.classFeatures[id].tag`; `maxDelta` is added to
 * that pool's derived max once per instance of the feat in `doc.build.feats`
 * (`deriveResourcePools` multiplies by the count it finds — right for the
 * many entries whose text says "take multiple times, effects stack", and a
 * soft-prereq-policy non-issue for the few without a Special clause, since an
 * illegal second instance is the player's call like any other unmet prereq).
 * Clean-room from d20pfsrd/Archives of Nethys, not transcribed from Foundry.
 *
 * `featureTag` accepts either a single tag or an array of tags (multi-target
 * follow-up — see `resources.ts`'s `collectFeatPoolBonuses` doc comment). A
 * multi-tag entry is for a feat whose RAW bonus applies to WHICHEVER of
 * several class features the character actually has (a mutually-exclusive
 * substitution across classes, e.g. antipaladin's Touch of Corruption
 * explicitly substituting for paladin's Lay on Hands — see
 * `extra-lay-on-hands` below), never "both at once": a character with both
 * tags' pools present (an implausible paladin/antipaladin multiclass) would
 * get the bonus applied to both, which is an accepted edge case, not a modeled
 * RAW scenario.
 */
export interface FeatPoolEffect {
  /** `RefData.classFeatures[...].tag`(s) of the pool(s) this feat's bonus targets. */
  featureTag: string | readonly string[];
  /**
   * Amount added to the pool's max, per instance of the feat taken. Either a
   * flat number (the overwhelmingly common case) or an ability-modifier delta
   * for the "add your Wisdom bonus" family (Extended Bane, Extended Animal
   * Focus): the named ability's modifier, floored at `min`, evaluated against
   * the character's DERIVED abilities at pool-derivation time.
   */
  maxDelta: number | { abilityMod: AbilityId; min: number };
}

export const FEAT_POOL_EFFECTS: Readonly<Record<string, FeatPoolEffect>> = {
  // Extra Rage: +6 rounds/day of rage (PF1 CRB p. 122).
  "extra-rage": { featureTag: "rage", maxDelta: 6 },

  // Extra Ki: +2 ki pool points (PF1 CRB p. 122).
  "extra-ki": { featureTag: "kiPool", maxDelta: 2 },

  // Extra Performance: +6 rounds/day of bardic performance (PF1 CRB p. 122).
  "extra-performance": { featureTag: "bardicPerformance", maxDelta: 6 },

  // Extra Channel: +2 uses/day of channel energy (PF1 CRB p. 122).
  "extra-channel": { featureTag: "channelEnergy", maxDelta: 2 },

  // Extra Lay On Hands: +2 uses/day of lay on hands (PF1 CRB p. 122) — AND,
  // per the antipaladin's own vendored Touch of Corruption description
  // (`class-features.json`, verbatim): "This ability is modified by any
  // feat, spell, or effect that specifically works with the lay on hands
  // paladin class feature. For example, the Extra Lay On Hands feat grants
  // an antipaladin 2 additional uses of the touch of corruption class
  // feature." `FeatPoolEffect` supports multiple `featureTag`s, so both tags
  // are wired here rather than left as a note: unambiguous RAW support
  // confirmed directly in the vendored text above, not just an inference.
  "extra-lay-on-hands": { featureTag: ["layOnHands", "touchOfCorruption"], maxDelta: 2 },

  // Extra Reservoir: +3 points to the arcane reservoir maximum (Advanced
  // Class Guide p. 12).
  "extra-reservoir": { featureTag: "arcaneReservoir", maxDelta: 3 },

  // Extra Arcane Pool: +2 points to the magus's arcane pool maximum (PF1
  // Ultimate Magic p. 10). The magus's Arcane Pool class feature already
  // carries a vendored `uses.maxFormula` tagged `arcanePool`, so it derives
  // generically via `deriveResourcePools` exactly like the five entries above;
  // no resources.ts change was needed.
  "extra-arcane-pool": { featureTag: "arcanePool", maxDelta: 2 },

  // ── The eight below are classified "pool": each class feature already
  // carries a vendored `uses.maxFormula` with the tag named here (verified
  // against class-features.json), so they derive generically exactly like
  // Extra Rage. Deltas are the vendored benefit text's own numbers, quoted per
  // entry.

  // Extra Bane (Ultimate Magic): "You can use your bane ability for 3
  // additional rounds per day."
  "extra-bane": { featureTag: "bane", maxDelta: 3 },

  // Extra Bombs (Advanced Player's Guide): "You can throw two additional
  // bombs per day." Repeatable per its Special clause; stacks per instance.
  "extra-bombs": { featureTag: "bomb", maxDelta: 2 },

  // Extra Grit (Ultimate Combat): "You gain 2 extra grit points at the start
  // of each day, and your maximum grit increases by 2." The pool model tracks
  // the max; the daily-start bump rides along since pools refill to max.
  // With only Amateur Gunslinger (whose 1-point pool isn't modeled) there's
  // no `grit`-tagged pool to raise, so the feat honestly does nothing here.
  "extra-grit": { featureTag: "grit", maxDelta: 2 },

  // Extra Inspiration (Advanced Class Guide): "You gain three extra use per
  // day of inspiration in your inspiration pool" (vendored text verbatim,
  // typo included). Repeatable with investigator levels per its Special
  // clause; the Amateur Investigator-only case has no modeled pool, as with
  // Extra Grit above.
  "extra-inspiration": { featureTag: "inspiration", maxDelta: 3 },

  // Extra Martial Flexibility (Advanced Class Guide): "You can use your
  // martial flexibility ability three additional times per day."
  "extra-martial-flexibility": { featureTag: "martialFlexibility", maxDelta: 3 },

  // Extra Mental Focus (Occult Adventures): "You gain 2 additional points of
  // mental focus."
  "extra-mental-focus": { featureTag: "mentalFocus", maxDelta: 2 },

  // Extra Mesmerist Tricks (Occult Adventures): "You can implant two
  // additional mesmerist tricks per day." Repeatable per its Special clause.
  "extra-mesmerist-tricks": { featureTag: "mesmeristTricks", maxDelta: 2 },

  // Extra Panache (Advanced Class Guide): "You gain two more panache points
  // at the start of each day, and your maximum panache increases by two."
  // Same max-tracking posture as Extra Grit; Amateur Swashbuckler-only case
  // likewise has no modeled pool to raise.
  "extra-panache": { featureTag: "panache", maxDelta: 2 },

  // ── Community-pack pool promotions (see feat-classification-community.ts
  // for the classification methodology). Deltas quote the vendored benefit
  // text.

  // Believer's Hands (Advanced Class Guide): "you instead gain one extra use of
  // lay on hands each day" — the "instead" branch applies exactly when the
  // character already has lay on hands, which is also the only case where a
  // layOnHands pool exists for this delta to land on; the other branch (a
  // standalone 1/day imitation at half level) has no pool and stays prose.
  "believer-s-hands": { featureTag: "layOnHands", maxDelta: 1 },

  // Expanded Phrenic Pool (Occult Adventures): "Your phrenic pool total
  // increases by 2 points."
  "expanded-phrenic-pool": { featureTag: "phrenicPool", maxDelta: 2 },

  // Extended Animal Focus (Advanced Class Guide): "Add your Wisdom bonus
  // (minimum 1) to the number of minutes per day that you can use your animal
  // focus ability."
  "extended-animal-focus": { featureTag: "animalFocus", maxDelta: { abilityMod: "wis", min: 1 } },

  // Extended Bane (Ultimate Magic): "Add your Wisdom bonus to the number of
  // rounds per day that you can use your bane ability." No minimum clause, so
  // floored at 0 rather than 1: a negative modifier shouldn't shrink the pool.
  "extended-bane": { featureTag: "bane", maxDelta: { abilityMod: "wis", min: 0 } },

  // Extra Touch Treatment (Occult Adventures): "You can use touch treatment
  // two additional times per day."
  "extra-touch-treatment": { featureTag: "touchTreatment", maxDelta: 2 },

  // Maddening Style / Mantis Style / Mantis Torment each carry an
  // unconditional "one additional use/attempt of Stunning Fist per day"
  // sentence BEFORE any "While using this style" clause — per the style-feat
  // rules only the prefixed clauses are stance-gated, so the extra daily use
  // applies regardless of stance (the in-stance DC riders stay prose).
  "maddening-style": { featureTag: "stunningFist", maxDelta: 1 },
  "mantis-style": { featureTag: "stunningFist", maxDelta: 1 },
  "mantis-torment": { featureTag: "stunningFist", maxDelta: 1 },

  // Practiced Tactician (Advanced Class Guide): "You can use your tactician
  // ability to grant allies a teamwork feat one additional time per day."
  // Repeatable per its Special clause; stacks per instance.
  "practiced-tactician": { featureTag: "tactician", maxDelta: 1 },

  // Extra Summons (community pf1-content pack; Advanced Class Guide): "You
  // gain 1 additional use of your summon monster spell-like ability per
  // day" (verbatim, this repo's vendored feat description — NOT the +2/day
  // this entry might be misremembered as). Repeatable "once for every five
  // summoner levels you possess", same "stacks per instance" shape as the
  // rest of this table. Both the summoner's "Summon Monster" class feature
  // and the unchained summoner's "Summon Monster (UC)" share the vendored
  // tag `summonMonster` (confirmed in class-features.json — both carry
  // `uses.maxFormula: "3 + @abilities.cha.mod"`), so a single tag covers
  // both variants without needing the multi-tag array Extra Lay On Hands
  // uses above.
  "extra-summons": { featureTag: "summonMonster", maxDelta: 1 },
};

/**
 * Situational feat effects for the saved-rolls attachment feature (see the
 * `SituationalFeatEntry` doc comment above). Deliberately kept OUT of
 * `FEAT_EFFECTS` — `compute()` must never read from this map. Each entry's
 * `effect()` is pure and takes the character's current BAB (for the
 * BAB-tiered feats) plus an optional variant `option` id.
 */
export const SITUATIONAL_FEAT_EFFECTS: Readonly<Record<string, SituationalFeatEntry>> = {
  // Point-Blank Shot: +1 attack and +1 damage with ranged weapons within 30 ft
  // (PF1 CRB p. 131).
  "point-blank-shot": {
    type: "situational",
    appliesTo: "ranged",
    effect: () => ({ attack: 1, damage: 1, note: "within 30 ft" }),
  },

  // Precise Shot: no -4 penalty on ranged attacks against a target engaged in
  // melee (PF1 CRB p. 131). No numeric effect here — the -4 it removes is
  // never modeled as an active penalty, so this is a reminder-only note.
  "precise-shot": {
    type: "situational",
    appliesTo: "ranged",
    effect: () => ({ note: "no −4 for firing into melee" }),
  },

  // Rapid Shot: one extra ranged attack at the highest bonus, all ranged
  // attacks that round take a -2 penalty; full attack only (PF1 CRB p. 131).
  "rapid-shot": {
    type: "situational",
    appliesTo: "ranged",
    effect: () => ({ attack: -2, extraAttacks: 1, note: "full attack only" }),
  },

  // Manyshot: the first attack of a full attack fires two arrows, dealing
  // double the ability/precision-independent damage once but rolling
  // precision damage (e.g. sneak attack) only once (PF1 CRB p. 130).
  // Not numerically modeled — reminder only.
  manyshot: {
    type: "situational",
    appliesTo: "ranged",
    effect: () => ({ note: "first attack: 2 arrows (precision damage once)" }),
  },

  // Deadly Aim: trade ranged attack bonus for damage, scaling with BAB
  // (PF1 CRB p. 119). p = 1 + floor(BAB / 4): -1/+2 at BAB 1-3, -2/+4 at
  // BAB 4-7, -3/+6 at BAB 8-11, -4/+8 at BAB 12-15, ...
  "deadly-aim": {
    type: "situational",
    appliesTo: "ranged",
    effect: (ctx) => {
      const p = 1 + Math.floor(ctx.bab / 4);
      return { attack: -p, damage: 2 * p };
    },
  },

  // Power Attack: trade melee attack bonus for damage, scaling with BAB
  // (PF1 CRB p. 131). p = 1 + floor(BAB / 4); attack penalty is always -p.
  // Damage bonus is 2p one-handed (default; also covers light/off-hand here
  // for simplicity -- two options only) or 3p two-handed.
  "power-attack": {
    type: "situational",
    appliesTo: "melee",
    options: [
      { id: "one-handed", label: "One-handed" },
      { id: "two-handed", label: "Two-handed" },
    ],
    effect: (ctx, option) => {
      const p = 1 + Math.floor(ctx.bab / 4);
      const damage = option === "two-handed" ? 3 * p : 2 * p;
      return { attack: -p, damage, damageHalvedOffHand: true };
    },
  },

  // Combat Expertise: trade melee attack bonus for a dodge AC bonus, scaling
  // with BAB (PF1 CRB p. 122) — same p = 1 + floor(BAB / 4) shape as Power
  // Attack/Deadly Aim (RAW technically caps p at 5, reached at BAB 16; left
  // uncapped here to match this file's existing Power Attack/Deadly Aim
  // precedent, which also don't hard-cap at their BAB-16 max). `acDelta` is
  // display-only — it never applies to the sheet's AC, only surfaces as a note
  // when this feat is attached to a saved roll.
  "combat-expertise": {
    type: "situational",
    appliesTo: "melee",
    effect: (ctx) => {
      const p = 1 + Math.floor(ctx.bab / 4);
      return { attack: -p, acDelta: p };
    },
  },

  // Furious Focus: ignore the Power Attack penalty on the first attack of a
  // full-attack action, or on a single attack made as a standard action
  // (PF1 CRB p. 124, Advanced Player's Guide). No standalone number here — it's
  // a modifier ON Power Attack, so the negation is folded in only when both
  // feats are attached to the same saved roll (see `foldAttachments` in
  // apps/web/src/model/savedRolls.ts). The note is the at-table reminder that
  // the cancellation is first-attack-only.
  "furious-focus": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({ note: "ignore Power Attack penalty on first attack each turn" }),
  },

  // Piranha Strike: the light-weapon analog of Power Attack (Advanced Player's
  // Guide, prereq Weapon Finesse + BAB 1). Same p = 1 + floor(BAB / 4) scaling
  // for the attack penalty, but the damage bonus is always +2p — there's no
  // two-handed variant (light weapons only), so no `options` unlike Power Attack.
  "piranha-strike": {
    type: "situational",
    appliesTo: "melee",
    effect: (ctx) => {
      const p = 1 + Math.floor(ctx.bab / 4);
      return { attack: -p, damage: 2 * p, damageHalvedOffHand: true, note: "light weapons only" };
    },
  },

  // The two-weapon fighting chain is deliberately absent here: fighting with
  // two weapons is a MODE (available to anyone, feats or not), not a feat
  // attachment, so its penalty table and off-hand sequence live in
  // `two-weapon-fighting.ts` and are applied by a saved roll's two-weapon
  // toggle, which picks up every owned chain feat automatically.

  // ── Note-only melee reminders (Power Attack tree + common single-attack /
  // full-attack combat feats). Same "player judges applicability, chip is a
  // reminder" posture as precise-shot / manyshot on the ranged side — no number
  // folds into the saved roll. Furious Focus's numeric negation is Power-Attack-
  // specific and lives in savedRolls.ts's foldAttachments; none of these hook it.

  // Cleave: one standard-action attack, plus a second against a foe adjacent to
  // the first if it hits (both at full BAB); -2 AC until your next turn (PF1 CRB
  // p. 119, prereq Power Attack). Not a full-attack sequence — reminder only (the
  // -2 AC is described in the note rather than via `acDelta`, which is a positive
  // dodge-bonus channel for Combat Expertise, not an AC penalty).
  cleave: {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({ note: "1 foe + 1 adjacent foe (both at full BAB); −2 AC until next turn" }),
  },

  // Great Cleave: Cleave with no cap — keep striking adjacent foes as long as
  // each attack connects; -2 AC until your next turn (PF1 CRB p. 124, prereq
  // Cleave + BAB 4).
  "great-cleave": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({
      note: "chain to each adjacent foe while you keep hitting; −2 AC until next turn",
    }),
  },

  // Cornugon Smash: when you damage a foe with Power Attack, make a free
  // Intimidate check to demoralize them (prereq Power Attack, Intimidate 6
  // ranks, BAB 1).
  "cornugon-smash": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({ note: "free Intimidate to demoralize when you damage with Power Attack" }),
  },

  // Dreadful Carnage: drop a foe to 0 or fewer hp with a melee attack → free
  // Intimidate to demoralize all foes within 30 ft (Ultimate Combat, prereq
  // Power Attack + BAB 11).
  "dreadful-carnage": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({ note: "drop a foe in melee → free Intimidate vs all foes within 30 ft" }),
  },

  // Furious Finish: while using Power Attack, deal maximum weapon damage on one
  // attack instead of rolling — but forgo Strength and other bonuses on that
  // attack roll; usable again only after 8 hours' rest (Ultimate Combat, prereq
  // Power Attack + BAB 6). The damage effect is a dice-maximize, not a flat
  // delta, so reminder only.
  "furious-finish": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({
      note: "Power Attack: max weapon damage on one attack (no Str/other attack bonus; 1/rest)",
    }),
  },

  // Vital Strike line: a single standard-action attack that rolls the weapon's
  // damage DICE extra times (2x / 3x / 4x) — other bonuses (Str, magic, …) are
  // added once, not multiplied (PF1 CRB p. 136, BAB 6/11/16). Dice-multiplication
  // isn't a flat damage delta this model can fold, so reminder only.
  "vital-strike": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({
      note: "single attack: roll weapon damage dice 2× (other bonuses added once)",
    }),
  },
  "improved-vital-strike": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({
      note: "single attack: roll weapon damage dice 3× (other bonuses added once)",
    }),
  },
  "greater-vital-strike": {
    type: "situational",
    appliesTo: "melee",
    effect: () => ({
      note: "single attack: roll weapon damage dice 4× (other bonuses added once)",
    }),
  },
};
