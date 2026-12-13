/**
 * One actionable review of a character's outstanding build choices (#248).
 *
 * Pure and DOM-free, like `buildSections.ts` beside it, and reading the same
 * model functions each section header already shows — so a review line, its
 * section badge and the level-up toast's "Spend it" target can never disagree.
 * Every entry names its choice, carries a count or reason, and knows where to
 * send the player; nothing here removes a pick, blocks play, or judges legality
 * the engine can't verify. A temporary combat effect is never a build change:
 * prerequisites and slot capacity are evaluated against `baselineSheet`, and
 * the skill budget uses `permanentIntMod`, so a Bull's Strength running out
 * does not "unmeet" a feat prereq.
 *
 * Grouping (the panel's three sections, in order):
 *  - "problem": overspent budgets, lapsed structured prereqs, slot conflicts —
 *    things that are wrong now and only a table ruling or an edit fixes.
 *  - "decision": things the character has earned and not chosen — missing
 *    core/class choices, ability increases, open feat slots, skill ranks,
 *    spells known, unfilled preparations. Never urgent past level 1, but the
 *    ones a returning player most needs listed in one place.
 *  - "reminder": optional or table-dependent — unchosen traits, prose-only
 *    prerequisites, an unnamed character. Deliberately quiet: these never
 *    count toward a badge or a mode-tab cue.
 */
import {
  classByTag,
  classFeatureLevel,
  collectGrantedFeatures,
  effectiveCasterClassLevel,
} from "@pf1/engine";
import type { CharacterDoc, RefData } from "@pf1/schema";

import { chosenArcanistExploitCount, expectedArcanistExploitCount } from "./arcanistExploits.js";
import { baselineSheet } from "./baseline.js";
import { abilityIncreaseBudget, domainSlotCount, totalLevel } from "./doc.js";
import {
  chosenFeatCountExcludingGranted,
  expectedFeatCount,
  featChoiceDescriptor,
} from "./feats.js";
import { gearSlotConflicts } from "./gearCategories.js";
import { chosenMagusArcanaCount, expectedMagusArcanaCount } from "./magusArcana.js";
import { chosenOracleRevelationCount, expectedOracleRevelationCount } from "./oracleRevelations.js";
import { classFeatureChoiceDescriptor } from "./featureChoices.js";
import {
  buildPrereqContext,
  evaluatePrereqs,
  prereqVerdicts,
  unqualifiedSelectedFeats,
} from "./prereqs.js";
import { prepareSlotStatuses } from "./reviewSpells.js";
import { permanentIntMod, skillBudget } from "./skills.js";
import {
  casterClassesOf,
  casterModelFor,
  knownSpellsFor,
  spellsKnownLimitsByLevel,
} from "./spellcasting.js";
import { spellLevelMap } from "./preparedSpells.js";
import { chosenTraitCount, expectedTraitCount } from "./traits.js";

/** How serious one entry is; orders the panel's groups and picks badge tones. */
export type ReviewKind = "problem" | "decision" | "reminder";

export interface ReviewTarget {
  /** DOM id of the section anchor to scroll to. */
  section: string;
  /**
   * CSS selector of the control to land on once the section is in view — a
   * picker subsection, the skills "Assign" button, a spell level group.
   * `focusReviewTarget` scrolls/focuses it.
   */
  focus?: string;
  /** Caster class tag to preselect in the Build Spells section's switcher. */
  casterClass?: string;
}

export interface ReviewEntry {
  kind: ReviewKind;
  /** The choice, named: "Sorcerer bloodline", "3 open feat slots". */
  title: string;
  /** Count or reason, short: "1 of 2 ranks left to spend". */
  detail: string;
  target: ReviewTarget;
}

/**
 * The whole review. Recomputed by the caller on every doc change (imports and
 * level-ups included); cheap enough to run per keystroke.
 */
export function buildReview(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  return [
    ...reviewProblems(doc, refData),
    ...reviewDecisions(doc, refData),
    ...reviewReminders(doc, refData),
  ];
}

// ---------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------

function reviewProblems(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  const entries: ReviewEntry[] = [];
  const level = totalLevel(doc);

  // Skill ranks over budget, split into the background pool's overflow and the
  // ordinary one: the overflow is ranks that had to fall back onto the normal
  // budget, so naming them explains where the overspend lives.
  const budget = skillBudget(doc, refData, permanentIntMod(doc, refData));
  const bg = budget.background;
  const ordinaryOver = -(budget.remaining + (bg?.overflow ?? 0));
  if (ordinaryOver > 0) {
    entries.push({
      kind: "problem",
      title: level === 0 ? "Skill ranks with no class levels" : "Skill ranks over budget",
      detail: `${ordinaryOver} more ${plural(ordinaryOver, "rank")} spent than earned${
        bg && bg.overflow > 0
          ? ` (${bg.overflow} background rank${bg.overflow === 1 ? "" : "s"} past the background pool count too)`
          : ""
      }`,
      target: { section: "section-skills", focus: ".spell-manager-launch" },
    });
  } else if (bg && bg.overflow > 0) {
    entries.push({
      kind: "problem",
      title: "Background ranks past the background pool",
      detail: `${bg.overflow} paid for out of ordinary ranks`,
      target: { section: "section-skills", focus: ".spell-manager-launch" },
    });
  }

  // Feats over budget.
  const featOver = chosenFeatCountExcludingGranted(doc, refData) - expectedFeatCount(doc, refData);
  if (featOver > 0) {
    entries.push({
      kind: "problem",
      title: "Feats over budget",
      detail: `${featOver} more ${plural(featOver, "feat")} taken than earned`,
      target: { section: "section-feats", focus: ".skill-manager-launch" },
    });
  }

  // Selected feats whose structured prerequisites no longer hold (typically a
  // required feat was removed). Never auto-removed per the hybrid policy; each
  // is listed with the unmet check so the player can see why.
  const base = baselineSheet(doc, refData);
  const prereqCtx = buildPrereqContext(doc, base, refData);
  for (const featId of unqualifiedSelectedFeats(doc.build.feats, prereqCtx)) {
    const feat = refData.feats[featId];
    if (!feat) continue;
    const verdicts = prereqVerdicts(evaluatePrereqs(feat, prereqCtx));
    const unmet = verdicts.filter((v) => v.kind === "unmet").map((v) => v.text);
    entries.push({
      kind: "problem",
      title: `${feat.name} no longer qualifies`,
      detail: unmet.length > 0 ? `Unmet: ${unmet.join(", ")}` : "A prerequisite is no longer met",
      target: { section: "section-feats", focus: ".is-unqualified" },
    });
  }

  // Two equipped items claiming one body slot (the gear panel's own conflict
  // badge, surfaced once here). Rings allow two; "none"/"slotless" items are
  // exempt by the same rule `gearSlotConflicts` applies.
  const conflicts = [...gearSlotConflicts(doc.build.gear, refData)];
  if (conflicts.length > 0) {
    entries.push({
      kind: "problem",
      title: "Equipment slot conflict",
      detail: `${conflicts.length} equipped ${plural(conflicts.length, "item")} in an already-claimed slot. A character wears one item per slot, except rings (two)`,
      target: { section: "section-gear", focus: ".badge-slot-conflict" },
    });
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

/** Class-granted single choices: field on `build`, label, picker anchor. */
interface ClassChoice {
  tag: string;
  label: string;
  focus: string;
  chosen: (doc: CharacterDoc) => string | string[] | undefined;
}

const CLASS_CHOICES: readonly ClassChoice[] = [
  {
    tag: "sorcerer",
    label: "Sorcerer bloodline",
    focus: ".bloodline-picker",
    chosen: (d) => d.build.sorcererBloodline,
  },
  {
    tag: "bloodrager",
    label: "Bloodrager bloodline",
    focus: ".bloodline-picker",
    chosen: (d) => d.build.bloodragerBloodline,
  },
  {
    tag: "oracle",
    label: "Oracle mystery",
    focus: ".mystery-picker",
    chosen: (d) => d.build.oracleMystery,
  },
  {
    tag: "oracle",
    label: "Oracle curse",
    focus: ".curse-picker",
    chosen: (d) => d.build.oracleCurse,
  },
  {
    tag: "psychic",
    label: "Psychic discipline",
    focus: ".discipline-picker",
    chosen: (d) => d.build.psychicDiscipline,
  },
  {
    tag: "witch",
    label: "Witch patron",
    focus: ".patron-picker",
    chosen: (d) => d.build.witchPatron,
  },
  {
    tag: "shaman",
    label: "Shaman spirit",
    focus: ".mystery-picker",
    chosen: (d) => d.build.shamanSpirit,
  },
  {
    tag: "cavalier",
    label: "Cavalier order",
    focus: ".order-picker",
    chosen: (d) => d.build.cavalierOrder,
  },
  {
    tag: "samurai",
    label: "Samurai order",
    focus: ".order-picker",
    chosen: (d) => d.build.cavalierOrder,
  },
];

function reviewDecisions(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  const entries: ReviewEntry[] = [];
  const level = totalLevel(doc);

  // No race / no class: the sheet's most basic unmade choices.
  if (!doc.identity.race) {
    entries.push({
      kind: "decision",
      title: "No race chosen",
      detail: "Racial ability modifiers, traits and languages all wait on it",
      target: { section: "section-race" },
    });
  }
  if (level === 0) {
    entries.push({
      kind: "decision",
      title: "No class levels",
      detail: "Hit points, saves, skill ranks and feat slots all come from class levels",
      target: { section: "section-classes" },
    });
  }

  // Unassigned ability-score increases.
  const allowedIncreases = abilityIncreaseBudget(doc);
  const assignedIncreases = doc.build.abilityIncreases?.length ?? 0;
  if (assignedIncreases < allowedIncreases) {
    entries.push({
      kind: "decision",
      title: "Ability score increases unassigned",
      detail: `${assignedIncreases} of ${allowedIncreases} assigned (one every 4 character levels)`,
      target: { section: "section-abilities", focus: ".subsection" },
    });
  }

  // Skill ranks left to spend across both pools.
  const budget = skillBudget(doc, refData, permanentIntMod(doc, refData));
  const bg = budget.background;
  const openRanks = budget.remaining + (bg?.remaining ?? 0);
  if (level > 0 && openRanks > 0) {
    entries.push({
      kind: "decision",
      title: "Skill ranks left to spend",
      detail: `${openRanks} of ${budget.total + (bg?.total ?? 0)} earned`,
      target: { section: "section-skills", focus: ".spell-manager-launch" },
    });
  }

  // Open feat slots.
  const openFeats = expectedFeatCount(doc, refData) - chosenFeatCountExcludingGranted(doc, refData);
  if (level > 0 && openFeats > 0) {
    entries.push({
      kind: "decision",
      title: "Open feat slots",
      detail: `${openFeats} of ${expectedFeatCount(doc, refData)} slots filled`,
      target: { section: "section-feats", focus: ".skill-manager-launch" },
    });
  }

  // Taken feats that declare a choose-one selection with none stored (Weapon
  // Focus with no weapon, Energy Resistance with no energy, ...).
  const unchosenFeats = doc.build.feats.filter((featId) => {
    const feat = refData.feats[featId];
    if (!feat) return false;
    if (!featChoiceDescriptor(feat.name)) return false;
    return doc.build.featChoices?.[featId] == null;
  });
  if (unchosenFeats.length > 0) {
    const names = unchosenFeats.map((id) => refData.feats[id]?.name ?? id);
    entries.push({
      kind: "decision",
      title: "Feats with no selection made",
      detail: `${names.join(", ")}: pick what each applies to`,
      target: { section: "section-feats", focus: ".feat-choice" },
    });
  }

  // Class-granted budgets the builder already counts (arcanist exploits, magus
  // arcana, oracle revelations).
  const openExploits = expectedArcanistExploitCount(doc, refData) - chosenArcanistExploitCount(doc);
  if (openExploits > 0) {
    entries.push({
      kind: "decision",
      title: "Arcanist exploits unpicked",
      detail: `${openExploits} of ${expectedArcanistExploitCount(doc, refData)} chosen`,
      target: { section: "section-classes", focus: ".arcanist-exploit-picker" },
    });
  }
  const openArcana = expectedMagusArcanaCount(doc, refData) - chosenMagusArcanaCount(doc);
  if (openArcana > 0) {
    entries.push({
      kind: "decision",
      title: "Magus arcana unpicked",
      detail: `${openArcana} of ${expectedMagusArcanaCount(doc, refData)} chosen`,
      target: { section: "section-classes", focus: ".magus-arcana-picker" },
    });
  }
  const openRevelations =
    expectedOracleRevelationCount(doc, refData) - chosenOracleRevelationCount(doc);
  if (openRevelations > 0) {
    entries.push({
      kind: "decision",
      title: "Oracle revelations unpicked",
      detail: `${openRevelations} of ${expectedOracleRevelationCount(doc, refData)} chosen`,
      target: { section: "section-classes", focus: ".revelation-picker" },
    });
  }

  // Single class-granted choices (bloodline, mystery, patron, ...), plus the
  // multi-slot ones (cleric domains, warpriest blessings).
  for (const choice of CLASS_CHOICES) {
    if (classFeatureLevel(doc, choice.tag) === 0) continue;
    const value = choice.chosen(doc);
    if (value != null && value !== "" && !(Array.isArray(value) && value.length === 0)) continue;
    entries.push({
      kind: "decision",
      title: `${choice.label} unchosen`,
      detail: `Your ${classByTag(refData, choice.tag)?.name ?? choice.tag} gets one at 1st level`,
      target: { section: "section-classes", focus: choice.focus },
    });
  }
  const domainSlots = domainSlotCount(doc);
  const chosenDomains = doc.build.clericDomains?.length ?? 0;
  if (domainSlots > 0 && chosenDomains < domainSlots) {
    entries.push({
      kind: "decision",
      title: "Domains unchosen",
      detail: `${chosenDomains} of ${domainSlots} picked (or an inquisition, for an inquisitor)`,
      target: { section: "section-classes", focus: ".domain-picker" },
    });
  }
  const chosenBlessings = doc.build.blessings?.length ?? 0;
  if (classFeatureLevel(doc, "warpriest") > 0 && chosenBlessings < 2) {
    entries.push({
      kind: "decision",
      title: "Blessings unchosen",
      detail: `${chosenBlessings} of 2 picked (a major and a minor blessing)`,
      target: { section: "section-classes", focus: ".blessing-picker" },
    });
  }

  // Spells known below the spontaneous-caster table, and class-feature
  // choose-ones the character has earned with nothing stored.
  entries.push(...reviewSpellDecisions(doc, refData));
  entries.push(...reviewFeatureChoices(doc, refData));

  // Unfilled preparations and spent slots — Play, not Build (a loadout resets
  // on rest, so it never counts toward a build badge).
  const base = baselineSheet(doc, refData);
  for (const { classTag, unfilled, spent, never } of prepareSlotStatuses(doc, refData, base)) {
    if (unfilled > 0) {
      entries.push({
        kind: "decision",
        title: "Spell slots not yet prepared",
        detail: `${unfilled} across levels, ${classTag ? `${classNameOf(refData, classTag)}: ` : ""}prepare before the day starts`,
        target: { section: "play-spells", casterClass: classTag ?? undefined },
      });
    }
    if (spent > 0) {
      entries.push({
        kind: "reminder",
        title: "Prepared spells spent",
        detail: `${spent} expended, ${never} never prepared. Refresh slots restores them without changing what's prepared`,
        target: { section: "play-spells", casterClass: classTag ?? undefined },
      });
    }
  }

  return entries;
}

function classNameOf(refData: RefData, tag: string): string {
  return classByTag(refData, tag)?.name ?? tag;
}

function reviewSpellDecisions(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  const entries: ReviewEntry[] = [];
  for (const { tag } of casterClassesOf(doc, refData)) {
    const model = casterModelFor(tag);
    if (!model) continue;
    const known = knownSpellsFor(doc, refData, tag);
    if (model.preparation === "spontaneous" && model.knownProgression) {
      const level = effectiveCasterClassLevel(doc, refData, tag);
      const limits = spellsKnownLimitsByLevel(model, level);
      const levelMap = spellLevelMap(refData, tag);
      const counts = new Map<number, number>();
      for (const id of known) {
        const lvl = levelMap.get(id);
        if (lvl !== undefined) counts.set(lvl, (counts.get(lvl) ?? 0) + 1);
      }
      const shortfalls = limits
        .map(({ level: lvl, limit }) => Math.max(0, limit - (counts.get(lvl) ?? 0)))
        .reduce((sum, n) => sum + n, 0);
      if (shortfalls > 0) {
        entries.push({
          kind: "decision",
          title: "Spells known unchosen",
          detail: `${shortfalls} below the ${classNameOf(refData, tag)} table`,
          target: { section: "section-spells", casterClass: tag },
        });
      }
    }
    if (model.grantsAllCantrips) continue; // cantrips are granted, never picked
  }
  return entries;
}

/**
 * Class-feature choose-ones that the character has earned with nothing
 * stored — resolved through the same descriptor lookup the builder's
 * `ClassFeaturesList` renders its dropdowns from, and keyed by the granting
 * feature's own vendored id, exactly the way `classFeatureChoice` reads them.
 */
function reviewFeatureChoices(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  const entries: ReviewEntry[] = [];
  const picks = doc.build.pickChoices ?? {};
  for (const grant of collectGrantedFeatures(doc, refData)) {
    const descriptor = classFeatureChoiceDescriptor(
      grant.classTag,
      grant.grant.name,
      grant.grant.featureId,
    );
    if (!descriptor) continue;
    if (picks[`classFeature:${grant.grant.featureId}`] != null) continue;
    entries.push({
      kind: "decision",
      title: `${grant.grant.name} choice unmade`,
      detail: `${descriptor.label}: pick one`,
      target: { section: "section-classes" },
    });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

function reviewReminders(doc: CharacterDoc, refData: RefData): ReviewEntry[] {
  const entries: ReviewEntry[] = [];

  const traitShortfall = expectedTraitCount(doc, refData) - chosenTraitCount(doc);
  if (traitShortfall > 0) {
    entries.push({
      kind: "reminder",
      title: "Traits short of the usual count",
      detail: `${chosenTraitCount(doc)} of ${expectedTraitCount(doc, refData)} taken (optional, and never blocking)`,
      target: { section: "section-traits" },
    });
  }

  // Feats whose prerequisites are prose-only ("alignment", "worshipper of ..."):
  // never an error, but never auto-verifiable either.
  const base = baselineSheet(doc, refData);
  const prereqCtx = buildPrereqContext(doc, base, refData);
  const manual: string[] = [];
  for (const featId of doc.build.feats) {
    const feat = refData.feats[featId];
    if (!feat) continue;
    const res = evaluatePrereqs(feat, prereqCtx);
    if (res.blocked) continue; // already a problem entry above
    if (res.softText) manual.push(feat.name);
  }
  if (manual.length > 0) {
    entries.push({
      kind: "reminder",
      title: "Table-dependent prerequisites",
      detail: `${manual.length} ${plural(manual.length, "feat")} with prose-only requirements (${manual.join(", ")}): the sheet cannot verify these`,
      target: { section: "section-feats", focus: ".ck-manual" },
    });
  }

  if (!doc.identity.name.trim()) {
    entries.push({
      kind: "reminder",
      title: "Character has no name",
      detail: "Set one on the Identity section",
      target: { section: "section-identity" },
    });
  }

  return entries;
}

function plural(n: number, word: string): string {
  return `${word}${n === 1 ? "" : "s"}`;
}
