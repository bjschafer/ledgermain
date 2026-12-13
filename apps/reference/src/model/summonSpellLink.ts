import { summonHref } from "../hooks/useHashRoute.js";
import { SUMMON_SPELL_LABEL, type SummonSpell } from "./summonLists.js";

export interface SummonSpellHelper {
  list: SummonSpell;
  level: number;
  /** The helper page's name, e.g. "Summon Monster III". */
  label: string;
  href: string;
}

const ROMAN_NUMERALS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix"] as const;

// Fully anchored, so the numeral alternation's order doesn't matter.
const SUMMON_SPELL_RE = /^summon (monster|nature's ally) (i|ii|iii|iv|v|vi|vii|viii|ix)$/i;

/** Summon Monster / Summon Nature's Ally I through IX by exact name; null for every other spell. */
export function detectSummonSpell(spellName: string): { list: SummonSpell; level: number } | null {
  // Typographic apostrophes name the same spell; the vendored records use the
  // straight one, but copied prose often doesn't.
  const normalized = spellName.trim().replace(/[‘’]/g, "'");
  const match = SUMMON_SPELL_RE.exec(normalized);
  if (!match) return null;
  const level = ROMAN_NUMERALS.findIndex((numeral) => numeral === match[2]!.toLowerCase()) + 1;
  if (level === 0) return null;
  return { list: match[1]!.toLowerCase() === "monster" ? "sm" : "sna", level };
}

/**
 * The `#/summon` helper page matching a summoning spell record, or null for
 * every other spell. The link carries the displayed caster level because the
 * helper's own CL is optional (absent means "1 round per caster level"). Any
 * query makes the helper read feats from the URL instead of the reader's
 * remembered toggles, so the link carries those remembered `feats` itself;
 * this site has no character to take feats from.
 */
export function summonSpellHelper(
  spellName: string,
  casterLevel: number,
  feats: readonly string[],
): SummonSpellHelper | null {
  const detected = detectSummonSpell(spellName);
  if (!detected) return null;
  return {
    ...detected,
    label: `${SUMMON_SPELL_LABEL[detected.list]} ${ROMAN_NUMERALS[detected.level - 1]!.toUpperCase()}`,
    href: summonHref(detected.list, detected.level, { cl: casterLevel, feats: [...feats] }),
  };
}
