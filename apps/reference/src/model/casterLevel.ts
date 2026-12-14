import type { Spell } from "@pf1/schema";

export const MIN_CASTER_LEVEL = 1;
export const MAX_CASTER_LEVEL = 40;

/**
 * The caster level a full caster first gets this spell at (1st level at CL 1,
 * 3rd at CL 5, …). It's the honest default for "what does this do when someone
 * casts it at me", and the input lets you dial in the actual caster.
 */
export function defaultCasterLevel(spell: Pick<Spell, "level">): number {
  return Math.max(MIN_CASTER_LEVEL, spell.level * 2 - 1);
}

/**
 * The input's text is a draft, not the level: replacing 5 with 8 passes through
 * an empty field, and a digit-by-digit edit must never commit a number the
 * player did not type. `cl` stays the last committed level until blur/Enter.
 */
export interface CasterLevelEdit {
  draft: string;
  cl: number;
}

/** Opens on `remembered` when the page's history entry carries one, else the default. */
export function startCasterLevelEdit(
  spell: Pick<Spell, "level">,
  remembered?: number,
): CasterLevelEdit {
  const cl = remembered ?? defaultCasterLevel(spell);
  return { draft: String(cl), cl };
}

/**
 * A spell page's CL, kept in its own history entry when the reader leaves for
 * the print view: that view replaces the app shell, so the page remounts on
 * Back and would otherwise reset to the default.
 */
const CL_STATE_KEY = "lmSpellCl";

export function casterLevelState(cl: number): Record<string, number> {
  return { [CL_STATE_KEY]: cl };
}

export function rememberedCasterLevel(state: unknown): number | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const cl = (state as Record<string, unknown>)[CL_STATE_KEY];
  return typeof cl === "number" &&
    Number.isInteger(cl) &&
    cl >= MIN_CASTER_LEVEL &&
    cl <= MAX_CASTER_LEVEL
    ? cl
    : undefined;
}

/** A `cl` URL parameter: a whole number from 1 through 40, else undefined (the page's own default applies). */
export function parseCasterLevelParam(raw: string | null | undefined): number | undefined {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(n) && n >= MIN_CASTER_LEVEL && n <= MAX_CASTER_LEVEL ? n : undefined;
}

/** Only a whole number inside 1 through 40 is usable while typing. */
export function parseCasterLevelDraft(draft: string): number | null {
  const text = draft.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= MIN_CASTER_LEVEL && n <= MAX_CASTER_LEVEL ? n : null;
}

/** The level the sheet's range, duration, and damage should use for this edit. */
export function displayedCasterLevel(edit: CasterLevelEdit): number {
  return parseCasterLevelDraft(edit.draft) ?? edit.cl;
}

/**
 * Blur/Enter settles the field. A number rounds and clamps into 1 through 40;
 * empty or unparseable text returns to the last committed level, so the field
 * always lands on a usable level without inventing digits mid-edit.
 */
export function commitCasterLevelEdit(edit: CasterLevelEdit): CasterLevelEdit {
  const text = edit.draft.trim();
  const n = text === "" ? Number.NaN : Number(text);
  const cl = Number.isFinite(n)
    ? Math.min(MAX_CASTER_LEVEL, Math.max(MIN_CASTER_LEVEL, Math.round(n)))
    : edit.cl;
  return { draft: String(cl), cl };
}
