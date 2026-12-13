/**
 * The bestiary page's worksheet: which adjustments the reader has toggled and
 * which conditions they have marked, composed in the fixed order
 * `applyAdjustments` should see them. The live panel and the printed card read
 * the same record, so a printed statblock matches the one on screen.
 */

import { conditionAdjustments } from "./conditions.js";
import { AUGMENT_SUMMONING, STATBLOCK_TEMPLATES } from "./templates.js";
import type { StatblockAdjustment } from "./types.js";

/** Every togglable adjustment, in the fixed order `applyAdjustments` should see them applied in. */
export const ADJUSTMENT_OPTIONS: readonly StatblockAdjustment[] = [
  ...STATBLOCK_TEMPLATES,
  AUGMENT_SUMMONING,
];

/** Templates and feats first, then marked conditions; unknown keys are ignored. */
export function worksheetAdjustments(
  adjustmentKeys: readonly string[],
  conditions: readonly string[],
): StatblockAdjustment[] {
  const applied = ADJUSTMENT_OPTIONS.filter((option) => adjustmentKeys.includes(option.key));
  return [...applied, ...conditionAdjustments(conditions)];
}
