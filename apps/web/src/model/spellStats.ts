import {
  NO_METAMAGIC_EFFECTS,
  metamagicDamageText,
  reachRangeUnits,
  tryEvaluateFormula,
  type MetamagicSpellEffects,
} from "@pf1/engine";
import type { AppliedMetamagic, Spell, SpellAction } from "@pf1/schema";

/**
 * Display-formatting for a spell's at-the-table facts — range, area/target,
 * duration, components, and damage — resolved against a concrete caster level
 * so `@cl`-scaled values (`medium` range, `@cl`-round durations, `(min(10,
 * @cl))d6` damage) show a real number instead of a formula.
 *
 * This is the counterpart to the DC/concentration math in `spellcasting.ts`:
 * everything here reads straight off the vendored spell data (`SpellAction`'s
 * `range`/`duration`/`area`/`damage`, plus `Spell.components`).
 *
 * Every formatter takes an optional {@link MetamagicSpellEffects} and applies
 * it to the number it prints: Extend doubles the duration, Enlarge and Reach
 * move the range band, Widen doubles the measurements in the area, and Empower
 * / Maximize / Intensified / Furious rewrite the damage. The aggregate is
 * built by the engine (`metamagic-effects.ts`) from the feats the player
 * toggled onto this casting; `NO_METAMAGIC_EFFECTS` is the default and leaves
 * every value exactly as it was.
 *
 * Caller convention (mirrors `spellSave` in `SpellDetail`): range, area,
 * duration, casting time, and damage come from the FIRST action that carries
 * the field, preferring an action with a real casting-time activation over a
 * `nonaction` one — a spell's `actions` mix cast variants (heal-living vs.
 * harm-undead, ranged vs. melee) with `nonaction` riders that piggyback on
 * another action instead of having their own casting time (Molten Orb's 1d6
 * splash follows its 2d6 direct hit; Slay Living's save-reduced 3d6 follows
 * its primary 12d6), and the vendored action order doesn't reliably put the
 * primary effect first. See {@link firstActionWith}.
 */

/**
 * `tryEvaluateFormula`/`metamagicDamageText` only swallow a {@link DiceTermError};
 * a genuine parse error still throws (the engine keeps that surfacing for its
 * own callers). But spell `range`/`duration`/`damage` fields carry prose the
 * DSL was never meant to parse — `"1 hour/level; see text"`, `"concentration"`,
 * `"1d8 + 11[Strength]"` — so display formatting must treat an unparseable
 * value as "unresolvable", never let it crash the sheet. These wrap both calls
 * to return null on ANY error.
 */
function safeEvaluate(src: string, cl: number): number | null {
  try {
    return tryEvaluateFormula(src, { cl });
  } catch {
    return null;
  }
}

/** {@link metamagicDamageText} under the same "never crash the sheet" wrapper. */
function safeMetamagicDamage(
  src: string,
  cl: number,
  fx: MetamagicSpellEffects,
  flat: number,
): string | null {
  try {
    return metamagicDamageText(src, { cl }, fx, flat);
  } catch {
    return null;
  }
}

/**
 * `nonaction` marks an action that costs nothing beyond the action already
 * being spent elsewhere — a splash/follow-up rider, or a reduced-effect
 * fallback on a successful save — rather than the spell's own casting time.
 */
function isPrimaryAction(action: SpellAction): boolean {
  return action.activation?.type !== "nonaction";
}

/**
 * The first action for which `pick` returns a value. Actions with a real
 * (non-`nonaction`) activation are tried first, in order, so a splash/rider
 * action never shadows the primary effect that follows it in the vendored
 * array; only if no such action yields a value do `nonaction` actions get a
 * turn, in original order, since some spells (e.g. Produce Flame) hang their
 * only damage off a `nonaction` touch-attack action.
 */
function firstActionWith<T>(
  spell: Spell,
  pick: (a: SpellAction) => T | undefined | null,
): T | undefined {
  for (const action of spell.actions) {
    if (!isPrimaryAction(action)) continue;
    const v = pick(action);
    if (v !== undefined && v !== null) return v;
  }
  for (const action of spell.actions) {
    const v = pick(action);
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

/**
 * PF1 range bands scale with caster level: close = 25 ft. + 5 ft./2 levels,
 * medium = 100 ft. + 10 ft./level, long = 400 ft. + 40 ft./level. Resolved to
 * a concrete distance for `cl`.
 */
function bandRangeFeet(units: string, cl: number): number | null {
  switch (units) {
    case "close":
      return 25 + 5 * Math.floor(cl / 2);
    case "medium":
      return 100 + 10 * cl;
    case "long":
      return 400 + 40 * cl;
    default:
      return null;
  }
}

const BAND_LABEL: Record<string, string> = { close: "Close", medium: "Medium", long: "Long" };

/**
 * Human range for the spell's primary action, e.g. `"Medium (140 ft.)"`,
 * `"Touch"`, `"30 ft."`, `"Personal"`. `null` when the data carries no range.
 */
export function formatSpellRange(
  spell: Spell,
  cl: number,
  fx: MetamagicSpellEffects = NO_METAMAGIC_EFFECTS,
): string | null {
  const range = firstActionWith(spell, (a) => a.range);
  if (!range?.units) return null;
  const { value } = range;
  // Reach Spell climbs the band first, then Enlarge doubles whatever band the
  // spell ends up in. Both only touch the named bands, so a touch/personal or
  // fixed-distance range falls through to the switch untouched.
  const units = reachRangeUnits(range.units, fx.rangeSteps);

  const bandFeet = bandRangeFeet(units, cl);
  if (bandFeet !== null) {
    return `${BAND_LABEL[units]} (${bandFeet * fx.rangeMultiplier} ft.)`;
  }

  switch (units) {
    case "touch":
      return "Touch";
    case "personal":
      return "Personal";
    case "melee":
      return "Melee";
    case "reach":
      return "Reach";
    case "unlimited":
      return "Unlimited";
    case "seeText":
    case "spec":
      return value?.trim() ? value.trim() : "See text";
    case "ft":
    case "mi": {
      const unitLabel = units === "mi" ? "mi." : "ft.";
      const n = value !== undefined ? safeEvaluate(value, cl) : null;
      if (n !== null) return `${n} ${unitLabel}`;
      return value?.trim() ? `${value.trim()} ${unitLabel}` : unitLabel;
    }
    default:
      return value?.trim() ? value.trim() : units;
  }
}

export interface SpellCoverageLine {
  label: "Target" | "Effect" | "Area";
  text: string;
}

/**
 * The statblock's Target, Effect, and Area lines for the spell's primary
 * action, verbatim, in print order; a spell prints whichever apply. Widen
 * Spell multiplies every measurement in an area or effect ("20-ft.-radius
 * spread" → "40-ft.-radius spread"), and only for the burst, emanation, and
 * spread shapes the feat applies to. A text that names none of them is left
 * alone rather than guessed at.
 */
export function formatSpellCoverage(
  spell: Spell,
  fx: MetamagicSpellEffects = NO_METAMAGIC_EFFECTS,
): SpellCoverageLine[] {
  const action = firstActionWith(spell, (a) => (a.target || a.effect || a.area ? a : null));
  if (!action) return [];
  const widen = (text: string) =>
    fx.areaMultiplier === 1 || !/\b(burst|emanation|spread)\b/i.test(text)
      ? text
      : text.replace(/\d+(?:\.\d+)?/g, (n) => String(Number(n) * fx.areaMultiplier));
  const out: SpellCoverageLine[] = [];
  const target = action.target?.trim();
  const effect = action.effect?.trim();
  const area = action.area?.trim();
  if (target) out.push({ label: "Target", text: target });
  if (effect) out.push({ label: "Effect", text: widen(effect) });
  if (area) out.push({ label: "Area", text: widen(area) });
  return out;
}

const DURATION_UNIT: Record<string, [singular: string, plural: string]> = {
  round: ["round", "rounds"],
  minute: ["minute", "minutes"],
  hour: ["hour", "hours"],
  day: ["day", "days"],
  week: ["week", "weeks"],
  month: ["month", "months"],
};

/**
 * Human duration for the spell's primary action, e.g. `"4 rounds"` (from
 * `{units:"round", value:"@cl"}` at CL 4), `"Instantaneous"`, or the verbatim
 * prose for `spec`/`seeText` values (`"1 minute/level (D) (see text)"`).
 */
export function formatSpellDuration(
  spell: Spell,
  cl: number,
  fx: MetamagicSpellEffects = NO_METAMAGIC_EFFECTS,
): string | null {
  const duration = firstActionWith(spell, (a) => a.duration);
  if (!duration?.units) return null;
  const { units, value } = duration;
  const mult = fx.durationMultiplier;
  // Instantaneous and permanent durations are the two Extend Spell explicitly
  // doesn't touch, so the multiplier never reaches them.
  const suffix = mult === 1 ? "" : ` ×${mult}`;

  switch (units) {
    case "inst":
      return "Instantaneous";
    case "perm":
      return "Permanent";
    case "seeText":
    case "spec":
      // Prose duration: no number to scale, so the multiplier is stated
      // rather than folded in ("1 minute/level (D) ×2").
      return (value?.trim() ? value.trim() : "See text") + suffix;
  }

  const labels = DURATION_UNIT[units];
  if (!labels) return (value?.trim() ? value.trim() : units) + suffix;
  if (value === undefined) return mult === 1 ? labels[1] : `${mult} ${labels[1]}`;
  const raw = safeEvaluate(value, cl);
  if (raw === null) return `${value.trim()} ${labels[1]}${suffix}`;
  // A halved duration (Fleeting Spell) rounds down but never to nothing.
  const n = mult === 1 ? raw : Math.max(1, Math.floor(raw * mult));
  return `${n} ${n === 1 ? labels[0] : labels[1]}`;
}

/** Fixed-cost action types — `cost` never multiplies these (SRD wording). */
const ACTIVATION_LABEL: Record<string, string> = {
  standard: "Standard action",
  move: "Move action",
  swift: "Swift action",
  immediate: "Immediate action",
  free: "Free action",
  attack: "Attack action",
  nonaction: "Not an action",
  special: "Special",
};

/**
 * Multi-round/long casting times, where `cost` (default 1) counts units, e.g.
 * SRD "Casting Time 3 full rounds" (Regenerate) or "10 minutes" (many rituals).
 * Distinct from {@link DURATION_UNIT} — that map's `day`/`week`/`month` never
 * apply to a cast time, and "full" (full-round action) isn't a duration unit
 * at all, so the two shapes only coincidentally overlap on round/minute/hour.
 */
const ACTIVATION_UNIT: Record<string, [singular: string, plural: string]> = {
  round: ["round", "rounds"],
  minute: ["minute", "minutes"],
  hour: ["hour", "hours"],
  full: ["full round", "full rounds"],
};

/**
 * Casting times shorter than a full-round action. Quicken Spell can replace
 * these (and a 1-full-round cast); RAW it can't touch anything longer. A
 * spontaneous caster's metamagic turns all of them into a full-round action:
 * the rules state that for a standard action and are silent on the faster
 * ones, so they get the same treatment rather than staying instant.
 */
const UNDER_FULL_ROUND: Record<string, true> = {
  standard: true,
  move: true,
  swift: true,
  immediate: true,
  free: true,
  attack: true,
};

const QUICKEN_SLUG = "quicken-spell";

/**
 * Metamagic added as the spell is cast rather than prepared (every
 * spontaneous caster, and the arcanist's cast-time metamagic), which RAW
 * lengthens the casting time. `waived` holds the applied feats an ability
 * (Metamagic Adept, Metamixing, ...) lets this cast add without that.
 */
export interface CastTimeMetamagic {
  waived: ReadonlySet<string>;
}

export interface SpellCastingTime {
  /** What this casting takes. */
  text: string;
  /** Why `text` differs from the spell's own casting time; null when it doesn't. */
  note: string | null;
}

function activationText(type: string, cost: number | undefined): string {
  const labels = ACTIVATION_UNIT[type];
  if (labels) {
    const n = cost ?? 1;
    return `${n} ${n === 1 ? labels[0] : labels[1]}`;
  }
  return ACTIVATION_LABEL[type] ?? type;
}

/**
 * The casting time of the spell's primary action with `metamagic` on it.
 * Quicken Spell makes a full round or less a swift action for any caster.
 * Otherwise only `castTime` metamagic changes it: a cast shorter than a
 * full-round action becomes one, and a longer cast takes one extra full
 * round (once, however many feats are applied), unless every applied feat
 * is in `castTime.waived`.
 */
export function spellCastingTime(
  spell: Spell,
  metamagic: readonly AppliedMetamagic[] = [],
  castTime?: CastTimeMetamagic,
): SpellCastingTime | null {
  const activation = firstActionWith(spell, (a) => a.activation);
  if (!activation?.type) return null;
  const { type, cost } = activation;
  const base = activationText(type, cost);
  if (metamagic.length === 0) return { text: base, note: null };

  const fullRounds = type === "full" ? (cost ?? 1) : 0;
  const underFullRound = UNDER_FULL_ROUND[type] === true;
  const normally = `normally ${base.toLowerCase()}`;
  if ((underFullRound || fullRounds === 1) && metamagic.some((m) => m.slug === QUICKEN_SLUG)) {
    return {
      text: ACTIVATION_LABEL.swift!,
      note: type === "swift" ? null : `Quickened, ${normally}`,
    };
  }
  if (!castTime) return { text: base, note: null };
  if (metamagic.every((m) => castTime.waived.has(m.slug))) {
    return { text: base, note: "Metamagic added as you cast, with no extra casting time" };
  }
  const text = underFullRound
    ? "Full-round action"
    : fullRounds > 0
      ? `${fullRounds + 1} full rounds`
      : `${base} plus 1 full round`;
  return { text, note: `Metamagic added as you cast takes longer, ${normally}` };
}

/**
 * Human casting time for the spell's primary action, e.g. `"Standard action"`,
 * `"3 full rounds"`, `"10 minutes"`. `null` when the data carries no
 * activation (shouldn't happen for a vendored spell, but every action here
 * tolerates missing fields).
 */
export function formatCastingTime(spell: Spell): string | null {
  return spellCastingTime(spell)?.text ?? null;
}

/** Component shorthand, e.g. `"V, S, M"`. `null` when the spell lists none. */
export function formatSpellComponents(spell: Spell): string | null {
  const c = spell.components;
  const parts: string[] = [];
  if (c.verbal) parts.push("V");
  if (c.somatic) parts.push("S");
  if (c.material) parts.push("M");
  if (c.focus) parts.push("F");
  if (c.divineFocus) parts.push("DF");
  return parts.length > 0 ? parts.join(", ") : null;
}

export interface SpellDamage {
  /** Resolved dice/number for `cl`, e.g. `"4d6"`, `"1d8+4"`, `"1d4+1"`. */
  text: string;
  /** Damage types on this part, e.g. `["fire"]`, `["positive"]`. */
  types: string[];
  /**
   * Number of projectiles this per-hit damage is dealt by, for a spell whose
   * effect count scales with caster level (Magic Missile → 4 missiles at CL 7,
   * Scorching Ray → 3 rays at CL 11). Resolved from `Spell.projectileCount`.
   * Absent (or 1) for the ~all spells that deal a single instance of damage —
   * the display shows a `×N` note only when this is > 1.
   */
  count?: number;
}

/**
 * Damage for the spell's primary damaging action, resolved to `cl`: dice terms
 * stay symbolic while `@cl` and numeric parts are evaluated, so Fireball's
 * `(min(10,@cl))d6` shows `"4d6"` at CL 4 and Cure Light Wounds' `1d8 +
 * min(5,@cl)` shows `"1d8+4"`. A formula that carries no dice at all resolves
 * to its plain number; a part that resolves to neither is dropped rather than
 * shown as raw DSL. `[]` when the spell deals no rolled damage.
 *
 * The damage FORMULA scales here; a spell whose effect COUNT scales instead
 * (Magic Missile's missiles, Scorching Ray's rays) carries a hand-authored
 * `@cl`-keyed `projectileCount` (the count is prose-only, not in the vendored
 * formula) — resolved to `count` here so the per-hit dice stay honest and the
 * display appends a `×N` note rather than folding the count into the dice.
 */
export function spellDamageParts(
  spell: Spell,
  cl: number,
  fx: MetamagicSpellEffects = NO_METAMAGIC_EFFECTS,
): SpellDamage[] {
  const parts = firstActionWith(spell, (a) =>
    a.damage?.parts.length ? a.damage.parts : undefined,
  );
  if (!parts) return [];
  // A count > 1 applies to the whole volley of per-hit parts; `undefined`
  // (unresolvable) and 1 both leave the ×N note off.
  const rawCount = spell.projectileCount ? safeEvaluate(spell.projectileCount, cl) : null;
  const count = rawCount !== null && rawCount > 1 ? rawCount : undefined;
  const out: SpellDamage[] = [];
  for (const part of parts) {
    const formula = part.formula?.trim();
    if (!formula) continue;
    // Furious Spell's flat damage lands once per target, so it rides on the
    // first part only rather than on every damage line the spell prints.
    const flat = out.length === 0 ? fx.flatDamage : 0;
    const text = safeMetamagicDamage(formula, cl, fx, flat);
    // Nothing resolved: drop the part. Printing the raw formula would put DSL
    // source in front of a player mid-turn, which reads as a bug even when the
    // number behind it is fine.
    if (text === null) continue;
    out.push({ text, types: part.types, count });
  }
  return out;
}
