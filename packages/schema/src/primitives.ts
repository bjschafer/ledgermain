/**
 * Shared primitive types used across reference data, character documents, and
 * derived sheets. These mirror the vocabulary used by the Foundry PF1 data
 * (ability/skill abbreviations, BAB/save tiers) so the data pipeline can map
 * 1:1 without a translation layer.
 */

/** Six ability scores, by their three-letter abbreviation. */
export type AbilityId = "str" | "dex" | "con" | "int" | "wis" | "cha";

export const ABILITY_IDS: readonly AbilityId[] = ["str", "dex", "con", "int", "wis", "cha"];

/**
 * Base-attack-bonus progression tier. PF1 has exactly three; the numeric table
 * per tier is fixed by the rules and lives in the engine, not here.
 */
export type BabTier = "high" | "med" | "low";

/**
 * Saving-throw progression tier. Base (20-level) classes use exactly two
 * ("high"/"good", "low"/"poor"), computed as `2 + floor(level/2)` and
 * `floor(level/3)` respectively (see `saveForLevels` in `@pf1/engine`
 * `tables.ts`).
 *
 * Prestige classes (10-level max) use DIFFERENT formulas for both their good
 * and poor saves — this isn't a simplification or a guess, it's directly
 * verified against the Core Rulebook's own tables (Eldritch Knight, Mystic
 * Theurge, Assassin all independently confirm both progressions below,
 * fetched from legacy.aonprd.com's raw HTML, not summarized):
 *
 * - `highPrestige` ("good" prestige save): `floor((level+1)/2)` — progresses
 *   1,1,2,2,3,3,4,4,5,5 across levels 1-10. No +2 at 1st level (unlike the
 *   base "high" tier's `2 + floor(level/2)`), which is how PF1 prevents a
 *   prestige class's good save from stacking an extra +2 on top of a
 *   multiclassed character's existing good save in the same ability.
 * - `lowPrestige` ("poor" prestige save): `floor((level+1)/3)` — progresses
 *   0,1,1,1,2,2,2,3,3,3 across levels 1-10. This is NOT the same as the base
 *   "low" tier's `floor(level/3)` (0,0,1,1,1,2,2,2,3,3) — the prestige poor
 *   progression reaches each new plateau one level earlier. (Verified: e.g.
 *   Eldritch Knight's Ref/Will and Mystic Theurge's Fort/Ref columns, and
 *   Assassin's Fort/Will columns, all match `lowPrestige` exactly; Wizard's
 *   Fort/Ref — a base-class poor save — matches base "low" exactly, ruling
 *   out a source-transcription error.)
 */
export type SaveTier = "high" | "low" | "highPrestige" | "lowPrestige";

/**
 * Skill identifiers are the Foundry abbreviations (e.g. "acr", "per", "kna").
 * Kept as a string for forward-compatibility with subskills (e.g. "crf.alchemy")
 * and homebrew; a closed union can be introduced later if needed.
 */
export type SkillId = string;

/**
 * Foundry renamed its skill keys from three-letter ids to full names
 * (`kna` -> `knowledge.nature`) in class-skill lists, change targets, actor
 * skills and some `@skills.*` formula paths, while most formulas still say
 * `@skills.<short>`. Every saved CharacterDoc keys ranks by the short id, so
 * both the data pipeline and the Foundry importer map back rather than
 * letting the rename through.
 */
export const FOUNDRY_LONG_SKILL_IDS: Readonly<Record<string, SkillId>> = {
  acrobatics: "acr",
  appraise: "apr",
  artistry: "art",
  bluff: "blf",
  climb: "clm",
  craft: "crf",
  diplomacy: "dip",
  disableDevice: "dev",
  disguise: "dis",
  escapeArtist: "esc",
  handleAnimal: "han",
  heal: "hea",
  intimidate: "int",
  "knowledge.arcana": "kar",
  "knowledge.dungeoneering": "kdu",
  "knowledge.engineering": "ken",
  "knowledge.geography": "kge",
  "knowledge.history": "khi",
  "knowledge.local": "klo",
  "knowledge.nature": "kna",
  "knowledge.nobility": "kno",
  "knowledge.planes": "kpl",
  "knowledge.religion": "kre",
  linguistics: "lin",
  lore: "lor",
  perception: "per",
  perform: "prf",
  profession: "pro",
  ride: "rid",
  senseMotive: "sen",
  sleightOfHand: "slt",
  spellcraft: "spl",
  stealth: "ste",
  survival: "sur",
  swim: "swm",
  useMagicDevice: "umd",
};

/** Maps a Foundry skill key to its short id, keeping any subskill suffix (`craft.alchemy` -> `crf.alchemy`). */
export function normalizeSkillId(id: string): SkillId {
  const whole = FOUNDRY_LONG_SKILL_IDS[id];
  if (whole) return whole;
  const dot = id.indexOf(".");
  if (dot < 0) return id;
  const base = FOUNDRY_LONG_SKILL_IDS[id.slice(0, dot)];
  return base ? `${base}${id.slice(dot)}` : id;
}

/** Creature size category abbreviations as used by the PF1 data. */
export type SizeId = "fine" | "dim" | "tiny" | "sm" | "med" | "lg" | "huge" | "grg" | "col";

/** A reference to a published source book + page(s). */
export interface SourceRef {
  id: string;
  pages?: string;
}

/**
 * A single typed modifier — the atom of the PF1 stacking engine. Foundry stores
 * these as `system.changes` on races, buffs, items, and class features.
 *
 * - `formula` is a Foundry roll-formula-dialect string (may reference `@data`
 *   paths and functions like `if`, `gte`, `min`); evaluated by the engine.
 * - `target` is what it modifies (e.g. "attack", "ac", "str", "skill.per",
 *   "bonusFeats").
 * - `type` is the stacking category (e.g. "untyped", "dodge", "morale",
 *   "enhancement", "racial", "deflection"). Same-type bonuses don't stack
 *   (highest wins); "dodge" and "untyped" always stack; penalties always stack.
 */
export interface Change {
  formula: string;
  target: string;
  type: string;
  /**
   * Foundry's change operator. Absent (or "add") means the formula's value is
   * added to the target like any other typed modifier. "set" means the
   * formula's *result* replaces the target's value outright rather than
   * adding to it (e.g. Slow halves speed via a set-change, not a penalty).
   * We deliberately do NOT carry Foundry's `priority` field — in the vendored
   * slice, every "set" change targets a speed/sense value, and the engine
   * resolves set-vs-set ordering itself (lowest value wins) rather than
   * relying on authored priority.
   */
  operator?: "add" | "set";
  /**
   * Buff gate: when present, this Change applies ONLY while at least one buff
   * in `CharacterDoc.live.activeBuffs` matches — for a hand-authored build
   * choice whose bonus rides *someone else's* buff rather than being
   * unconditionally granted (the motivating case: a barbarian rage power like
   * Raging Climber only works "while raging", where "raging" is the
   * separately-toggled Rage buff, not the rage power itself — see
   * `@pf1/engine` `rage-powers.ts`). Absent means always-on and unconditional,
   * so adding a gate remains backward compatible with no doc migration.
   *
   * Matched by `ActiveBuff.buffId` (a `RefData.buffs` id) and/or
   * `ActiveBuff.effectTag` (a hand-authored toggle id) — **never** by display
   * name; name-based reference-data lookups have caused real cross-branch bugs
   * in this project (the Seeker/summoner-archetype lesson), and a buff can be
   * renamed/reworded upstream without this gate silently breaking. The
   * `buffIds`/`effectTags` lists are one OR group; `requiredEffectTags`, when
   * present, is an additional AND group whose entries must all be active.
   * Evaluated at collect-time by `@pf1/engine` `collect.ts`'s
   * `buffGateSatisfied`, reading only `doc.live.activeBuffs` — `compute` stays
   * pure.
   */
  activeWhenBuff?: BuffGate;
  /**
   * Save-category scope: when present, this Change does NOT contribute to the
   * save's headline total, and instead contributes only to the conditional
   * totals for the categories named here (`SAVE_CATEGORIES` keys in
   * `@pf1/engine`). The motivating shape is a bonus scoped to a *source
   * category* rather than to a save, e.g. Superstition's morale bonus on
   * saves "against spells, spell-like abilities, and supernatural abilities":
   * applying it to `will` unconditionally would inflate every Will save,
   * which is why these entries were prose rather than Changes.
   *
   * Listing several keys means the bonus applies to each of them
   * independently (an OR, not an intersection) — a bonus that needs *two*
   * conditions at once has no representation here and stays prose.
   *
   * Only meaningful on save targets (`fort`/`ref`/`will`/`allSavingThrows`);
   * ignored elsewhere. Absent (the default, and what every other `Change` in
   * this codebase uses) means the Change applies unconditionally, so this is
   * fully backward compatible with no doc migration.
   */
  saveCategories?: readonly string[];
  /**
   * Maneuver-category scope: when present, this Change does NOT contribute to
   * the headline `cmb`/`cmd` total, and instead contributes only to the
   * conditional totals for the maneuvers named here (`MANEUVER_CATEGORIES`
   * keys in `@pf1/engine`). The motivating shape is a bonus scoped to one
   * combat maneuver rather than to CMB/CMD as a whole, e.g. "+2 on attempts
   * to trip" or "+4 CMD against disarm attempts" — applying either
   * unconditionally would inflate every other maneuver, which is why these
   * entries were prose rather than Changes.
   *
   * Listing several keys means the bonus applies to each of them
   * independently (an OR, not an intersection) — a bonus that needs *two*
   * conditions at once has no representation here and stays prose.
   *
   * Only meaningful on `cmb`/`cmd` targets; ignored elsewhere. Absent (the
   * default, and what every other `Change` in this codebase uses) means the
   * Change applies unconditionally, so this is fully backward compatible with
   * no doc migration.
   */
  maneuverCategories?: readonly string[];
  /**
   * AC-category scope: when present, this Change does NOT contribute to AC's
   * headline totals, and instead contributes only to the conditional totals
   * for the attack categories named here (`AC_CATEGORIES` keys in
   * `@pf1/engine`). The motivating shape is a bonus scoped to a category of
   * attacks rather than to AC as a whole, e.g. Trap Sense's "+1 dodge bonus
   * to AC against attacks made by traps" — applying it unconditionally would
   * inflate AC against everything else, which is why these entries were
   * prose rather than Changes.
   *
   * Listing several keys means the bonus applies to each of them
   * independently (an OR, not an intersection) — a bonus that needs *two*
   * conditions at once has no representation here and stays prose.
   *
   * Only meaningful on the bare `ac` target (`aac`/`sac`/`nac` never carry a
   * scope — no armor/shield/natural bonus in the vendored slice is
   * conditional this way); ignored elsewhere, including the CMD
   * auto-derivation from AC, which a scoped bonus never feeds. Absent (the
   * default, and what every other `Change` in this codebase uses) means the
   * Change applies unconditionally, so this is fully backward compatible
   * with no doc migration.
   */
  acCategories?: readonly string[];
}

/**
 * The match criteria for {@link Change.activeWhenBuff} — see that field's
 * doc comment for semantics. `buffIds` and `effectTags` form an optional OR
 * group; both may be set at once (e.g. a gate that should fire off of either
 * a vendored buff OR a hand-authored toggle representing "morally the same"
 * activated state). `requiredEffectTags` is a separate AND group and may be
 * used alone or in combination with that OR group.
 */
export interface BuffGate {
  /** `RefData.buffs` ids — matches `ActiveBuff.buffId`. */
  buffIds?: readonly string[];
  /** Hand-authored toggle ids — matches `ActiveBuff.effectTag`. */
  effectTags?: readonly string[];
  /**
   * Additional hand-authored toggle ids that must ALL be active. Combined
   * with the ordinary OR match above when both are present. This expresses
   * conjunctions such as "Crane Style is active AND the character is fighting
   * defensively or using total defense" without inventing a combined toggle.
   */
  requiredEffectTags?: readonly string[];
}

/**
 * Free-text note attached to a target (e.g. "+2 vs Enchantment"). These are not
 * mechanically applied by the engine; they surface as reminders on the sheet.
 */
export interface ContextNote {
  target: string;
  text: string;
}

/**
 * A PF1 character-trait category. The engine's 28 hand-authored entries use
 * one of the traditional four ("Combat" | "Faith" | "Magic" | "Social"); the
 * vendored catalog (`RefData.traits`) adds many more — Foundry's `traitType`
 * values Title-Cased ("Region", "Race", "Campaign", "Religion", "Drawback",
 * "Faction", "Equipment", "Mount", "Cosmic", "Family", "Exemplar"). Kept as
 * `string` (not a closed union) so neither side needs to enumerate the other's
 * values; the "two different categories" reminder (`model/traits.ts`
 * `traitsNeedWarning`) is a soft warning that works over any string. Lives
 * here (rather than beside the engine's hand-authored `TRAITS` table) so
 * `CharacterDoc.build.homebrew.traits` — a schema-level field — can reference
 * the same shape a homebrew trait must conform to.
 */
export type TraitCategory = string;

/**
 * Shape shared by every entry in the engine's hand-authored `TRAITS` table
 * (`@pf1/engine` `traits.ts`, which re-exports this type), the vendored
 * catalog (`RefData.traits`, converted to this shape by the engine's
 * `mergedTraits`/`resolveTraitDef`), and user-authored entries in
 * `CharacterDoc.build.homebrew.traits` — all three flow through the same
 * lookup in `collect.ts`, so one definition covers all of them.
 */
export interface TraitDef {
  id: string;
  name: string;
  category: TraitCategory;
  /**
   * Short rules summary shown inline in the picker. Every hand-authored and
   * homebrew entry carries one; a vendored catalog entry doesn't (there's no
   * hand-curated one-liner for ~2,000 items) — the UI falls back to the
   * collapsible `description` for those (same posture as `FeatEntry`, which
   * never had a summary field at all).
   */
  summary?: string;
  /** Typed modifiers granted by the trait (empty when purely situational/prose). */
  changes: Change[];
  /** Non-mechanical reminders (situational scope, class-skill grants, etc.). */
  contextNotes?: ContextNote[];
  /**
   * Fixed class-skill grants ("Perception is always a class skill for you"),
   * unioned into `compute()`'s classSkillSet — same semantics as the feat
   * `classSkills` axis. Base skill ids only; a grant naming one specific
   * Craft/Profession/Perform instance is not expressible and stays prose.
   */
  classSkills?: readonly string[];
  /** True when the trait has no flat modifier the static sheet applies. */
  displayOnly?: boolean;
  /** Full HTML description — vendored catalog entries only. */
  description?: string;
  sources?: SourceRef[];
  /** Free-form tags carried from the vendored catalog (e.g. faction names). */
  tags?: string[];
  /**
   * Limited-use resource, mirroring `Feat.uses`/`RacialTrait.uses` — a
   * once-per-day campaign/faction trait like "A Sure Thing". Vendored catalog
   * entries only (a minority carry it); the 28 hand-authored entries have
   * none.
   */
  uses?: { maxFormula?: string; per?: string };
}

/** Base fields shared by every reference-data entity. */
export interface RefEntity {
  /** Foundry document id (the `_id` field / filename suffix). */
  id: string;
  name: string;
  /** Full Foundry UUID: `Compendium.pf1.<pack>.Item.<id>`. */
  uuid: string;
  /** HTML description text, retained verbatim from the source. */
  description?: string;
  sources?: SourceRef[];
}
