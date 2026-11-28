/**
 * Shared "buff sharing" routing logic for creatures that ride along with a
 * master character and can receive a subset of the master's active buffs
 * applied onto their OWN derived sheet — currently the tracked familiar
 * (`familiar.ts`) and the tracked animal companion (`companion.ts`). Both
 * follow the identical PF1 "Share Spells"-style rule: a shared buff's
 * `changes[]` are evaluated against the master's roll data and bucketed by
 * target into AC / saves / skills / attack / damage / ability / speed /
 * initiative buckets, each resolved through the same typed- stacking
 * (`resolveStack`) path used everywhere else in the engine.
 *
 * Extracted out of `familiar.ts` (where this logic originated) so the
 * familiar and companion derivations can't silently diverge — see each
 * module's own doc comment for what's deliberately NOT routed (HP,
 * DR/resistances, and `operator: "set"` speed semantics).
 */

import type { AbilityAfflictions, AbilityId, ActiveBuff, Change } from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { acBonusType, isDodgeBonusType } from "./ac-bonus-types.js";
import { BUFF_CHANGE_PATCHES } from "./buff-effects.js";
import { tryEvaluateFormula, type RollData } from "./formula.js";
import type { ScopedSaveModifier } from "./save-categories.js";
import { resolveStack, type TypedModifier } from "./stacking.js";

/** An AC-bucketed shared modifier, tagged with which AC bucket it belongs to. */
export type AcCandidate = TypedModifier & { category: string };

/**
 * Movement-speed change targets, mirroring `compute.ts`'s own
 * `applySpeedTarget` naming (duplicated locally — compute.ts's is private).
 * Maps a `Change.target` string to the `speeds` record key it feeds.
 */
const SPEED_TARGET_MODE: Readonly<Record<string, string>> = {
  landSpeed: "land",
  flySpeed: "fly",
  swimSpeed: "swim",
  climbSpeed: "climb",
  burrowSpeed: "burrow",
};

/** `@item.level`/`@cl` in a shared buff's formula = the buff's own caster/effect level. */
function withBuffCasterLevel(buff: Pick<ActiveBuff, "casterLevel">, rollData: RollData): RollData {
  return buff.casterLevel === undefined
    ? rollData
    : { ...rollData, cl: buff.casterLevel, item: { level: buff.casterLevel } };
}

/** Evaluate a shared buff's change formula; malformed/dice formulas contribute 0 rather than crashing. */
function evalShared(formula: string, rollData: RollData): number {
  try {
    const value = tryEvaluateFormula(formula, rollData);
    return value === null || Number.isNaN(value) ? 0 : value;
  } catch {
    return 0;
  }
}

/**
 * Devotion (+4 morale bonus on Will saves against enchantment spells and
 * effects) as a save modifier. The animal companion, eidolon, and phantom all
 * unlock the identical ability from their own progression tables, and all
 * three resolve their saves here rather than through `compute.ts`, so the one
 * copy lives beside the routing they share.
 */
export const DEVOTION_WILL_MODIFIER: ScopedSaveModifier = {
  type: "morale",
  value: 4,
  source: "Devotion",
  saveCategories: ["enchantment"],
};

/** Every shared buff's `changes[]`, evaluated and bucketed by target — see module doc comment. */
export interface RoutedSharedBuffs {
  ac: AcCandidate[];
  /**
   * Save buckets keep each modifier's `saveCategories` scope: a shared
   * "+4 vs. spells" must not inflate the creature's headline saves any more
   * than it does the master's. Resolve these with `resolveSave`, never a bare
   * `resolveStack`.
   */
  fort: ScopedSaveModifier[];
  ref: ScopedSaveModifier[];
  will: ScopedSaveModifier[];
  skill: Map<string, TypedModifier[]>;
  /**
   * Global skill-check modifiers (`target: "skills"` — e.g. shaken/sickened's
   * "-2 on skill checks") — applies to EVERY skill in addition to any
   * per-skill `skill.*` modifiers above, mirroring `compute.ts`'s own
   * `globalSkillMods` handling for the master.
   */
  skillsGlobal: TypedModifier[];
  ability: Record<AbilityId, TypedModifier[]>;
  attack: TypedModifier[];
  damage: TypedModifier[];
  speed: Map<string, TypedModifier[]>;
  init: TypedModifier[];
}

/**
 * True if {@link routeSharedBuffs} lands a change with this target anywhere
 * on the creature's sheet; every other target is silently dropped there. Lets
 * a form offer only the targets that will actually do something.
 * Must stay in step with the branches below.
 */
export function isSharedCreatureTarget(target: string): boolean {
  return (
    target === "ac" ||
    target === "aac" ||
    target === "sac" ||
    target === "nac" ||
    target === "fort" ||
    target === "ref" ||
    target === "will" ||
    target === "allSavingThrows" ||
    target === "skills" ||
    target.startsWith("skill.") ||
    (ABILITY_IDS as readonly string[]).includes(target) ||
    target === "attack" ||
    target === "mattack" ||
    target === "damage" ||
    target === "wdamage" ||
    target === "init" ||
    target in SPEED_TARGET_MODE
  );
}

/**
 * A creature's own permanent modifiers (`changes` on its build) as a synthetic
 * buff, so they enter {@link routeSharedBuffs} alongside shared buffs and
 * conditions. Empty when there are none.
 */
export function permanentChangesBuff(
  build: { changes?: readonly Change[] } | undefined,
): ActiveBuff[] {
  const changes = build?.changes ?? [];
  if (changes.length === 0) return [];
  return [{ instanceId: "permanent", name: "Permanent bonuses", changes: [...changes] }];
}

/**
 * A creature's own ability drain, damage and penalty as synthetic buffs, so
 * they reach every Str/Dex/Con-derived number through
 * {@link applySharedAbilityBonuses}. Drain lowers the score point for point.
 * Damage and penalty cost only the modifier, 1 per 2 points (CRB p. 555), so
 * they subtract the even part: `floor((s - 2k - 10) / 2)` is exactly `k` below
 * `floor((s - 10) / 2)` whatever the score's parity. Empty when there are none.
 */
export function abilityAfflictionBuffs(live: AbilityAfflictions | undefined): ActiveBuff[] {
  const kinds = [
    { map: live?.abilityDrain, name: "Ability drain", id: "ability-drain", modOnly: false },
    { map: live?.abilityDamage, name: "Ability damage", id: "ability-damage", modOnly: true },
    { map: live?.abilityPenalty, name: "Ability penalty", id: "ability-penalty", modOnly: true },
  ];
  const buffs: ActiveBuff[] = [];
  for (const { map, name, id, modOnly } of kinds) {
    const changes: Change[] = [];
    for (const ability of ABILITY_IDS) {
      const points = map?.[ability] ?? 0;
      const value = modOnly ? 2 * Math.floor(points / 2) : points;
      if (value > 0) changes.push({ target: ability, type: "untyped", formula: String(-value) });
    }
    if (changes.length > 0) buffs.push({ instanceId: id, name, changes });
  }
  return buffs;
}

/**
 * Evaluate + bucket every shared buff's `changes[]` by target:
 *   - AC (`ac`/`aac`/`sac`/`nac` targets)
 *   - saves (`fort`/`ref`/`will`/`allSavingThrows`)
 *   - skills (`skill.*`, plus a global `skills` bucket)
 *   - attack rolls (`attack`/`mattack` targets — applied to every attack line
 *     alike, matching the no-provenance-split posture of both callers)
 *   - damage rolls (`damage`/`wdamage` targets — folds `wdamage` ["weapon
 *     damage"] into the same bucket as `damage`, since every one of these
 *     creatures attacks exclusively with natural weapons, which count as
 *     "weapon damage" for effects like sickened's penalty)
 *   - ability scores (`str`/`dex`/`con`/`int`/`wis`/`cha` targets)
 *   - movement speed (`landSpeed`/`flySpeed`/`swimSpeed`/`climbSpeed`/`burrowSpeed`)
 *   - initiative (`init` target)
 * `operator: "set"` changes are NOT honored for speed — shared buffs are
 * player buffs, not conditions, so nothing shareable in the vendored data
 * ever sets an absolute speed. (That work also feeds this function each
 * creature's OWN active `CONDITIONS` entries, reshaped as synthetic
 * `ActiveBuff`s — see `companion.ts`'s `conditionChangeSources` — so a
 * condition's `Change[]` go through the exact same routing as a shared buff.)
 */
export function routeSharedBuffs(
  buffs: readonly ActiveBuff[],
  rollData: RollData,
): RoutedSharedBuffs {
  const routed: RoutedSharedBuffs = {
    ac: [],
    fort: [],
    ref: [],
    will: [],
    skill: new Map(),
    skillsGlobal: [],
    ability: { str: [], dex: [], con: [], int: [], wis: [], cha: [] },
    attack: [],
    damage: [],
    speed: new Map(),
    init: [],
  };
  const abilityTargets = new Set<string>(ABILITY_IDS);

  for (const buff of buffs) {
    const buffRollData = withBuffCasterLevel(buff, rollData);
    // Same hand-authored patches `collect.ts` applies to the master's own
    // buffs (`buff-effects.ts`), so a shared bless reaches the creature with
    // its "vs. fear" half intact rather than only its attack half.
    for (const ch of [...buff.changes, ...(BUFF_CHANGE_PATCHES[buff.name] ?? [])]) {
      const value = evalShared(ch.formula, buffRollData);
      if (!value) continue;
      const mod: TypedModifier = {
        type: ch.type || "untyped",
        value,
        source: buff.name,
        sourceId: buff.instanceId,
      };
      const speedMode = SPEED_TARGET_MODE[ch.target];
      if (ch.target === "ac" && (ch.acCategories?.length ?? 0) > 0) {
        // A category-scoped AC bonus (vs. traps, vs. incorporeal touch) never
        // reaches a headline AC, and these creatures print no AC conditional
        // lines, so it has nowhere to land.
        continue;
      }
      if (ch.target === "ac" || ch.target === "aac" || ch.target === "sac" || ch.target === "nac") {
        // Same highest-wins normalization the master's own sheet applies.
        mod.type = acBonusType(ch.target, mod.type);
        const category =
          ch.target === "aac"
            ? "armor"
            : ch.target === "sac"
              ? "shield"
              : ch.target === "nac"
                ? "natural"
                : isDodgeBonusType(ch.type)
                  ? "dodge"
                  : ch.type === "deflection"
                    ? "deflection"
                    : "generic";
        routed.ac.push({ ...mod, category });
      } else if (ch.target === "fort") {
        routed.fort.push({ ...mod, saveCategories: ch.saveCategories });
      } else if (ch.target === "ref") {
        routed.ref.push({ ...mod, saveCategories: ch.saveCategories });
      } else if (ch.target === "will") {
        routed.will.push({ ...mod, saveCategories: ch.saveCategories });
      } else if (ch.target === "allSavingThrows") {
        const scoped: ScopedSaveModifier = { ...mod, saveCategories: ch.saveCategories };
        routed.fort.push(scoped);
        routed.ref.push(scoped);
        routed.will.push(scoped);
      } else if (ch.target === "skills") {
        routed.skillsGlobal.push(mod);
      } else if (ch.target.startsWith("skill.")) {
        const id = ch.target.slice("skill.".length);
        const arr = routed.skill.get(id);
        if (arr) arr.push(mod);
        else routed.skill.set(id, [mod]);
      } else if (abilityTargets.has(ch.target)) {
        routed.ability[ch.target as AbilityId].push(mod);
      } else if (ch.target === "attack" || ch.target === "mattack") {
        routed.attack.push(mod);
      } else if (ch.target === "damage" || ch.target === "wdamage") {
        routed.damage.push(mod);
      } else if (ch.target === "init") {
        routed.init.push(mod);
      } else if (speedMode) {
        const arr = routed.speed.get(speedMode);
        if (arr) arr.push(mod);
        else routed.speed.set(speedMode, [mod]);
      }
    }
  }
  return routed;
}

/**
 * Apply shared ability-score bonuses to a creature's own base ability scores
 * BEFORE deriving anything that depends on them — this is what makes them
 * cascade into AC (Dex), saves (Con/Dex/Wis), CMB/CMD (Str/Dex), skills,
 * attacks (Str/Dex), and initiative (Dex) exactly the way the creature's own
 * base ability scores already do, with no separate "shared bonus" pathway
 * downstream of this call.
 */
export function applySharedAbilityBonuses(
  abilities: Record<AbilityId, { score: number; mod: number }>,
  sharedAbility: Record<AbilityId, TypedModifier[]>,
  abilityMod: (score: number) => number,
): Record<AbilityId, { score: number; mod: number }> {
  const result = { ...abilities };
  for (const id of ABILITY_IDS) {
    const bonus = resolveStack(sharedAbility[id]).total;
    if (bonus) {
      const newScore = result[id].score + bonus;
      result[id] = { score: newScore, mod: abilityMod(newScore) };
    }
  }
  return result;
}

/** Add shared-buff speed bonuses onto a creature's base speeds, one typed-stacking resolve per movement mode. */
export function applySharedSpeeds(
  base: Readonly<Record<string, number>>,
  sharedSpeed: ReadonlyMap<string, TypedModifier[]>,
): Record<string, number> {
  const speeds = { ...base };
  for (const [mode, mods] of sharedSpeed) {
    const bonus = resolveStack(mods).total;
    if (bonus) speeds[mode] = (speeds[mode] ?? 0) + bonus;
  }
  return speeds;
}
