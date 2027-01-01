import type { Feat } from "@pf1/schema";

import type { RawDoc } from "../util/packs.js";
import { makeUuid } from "../util/uuid.js";
import {
  asStringArray,
  descriptionValue,
  normalizeSources,
  normalizeUses,
  type UuidResolver,
} from "./common.js";
import { parsePrerequisites } from "./prereqs.js";

const COMBAT_TRICK_HEADING = "<h3>Combat Trick (requires the Combat Stamina feat)</h3>";

const COMBAT_TRICK_H_RE = /<(h[2-4])>\s*Combat Trick\s*<\/\1>\s*<p>\s*(?:Source)?\s*:?\s*/g;

const COMBAT_TRICK_BOLD_RE =
  /(<p>|<br ?\/?>)\s*<(strong|b)>(?:\s|<br ?\/?>)*Combat Trick(?: \(from the Combat Stamina feat\))?\s*(?:<br ?\/?>)?\s*<\/\2>\s*(?::\s*|<br ?\/?>\s*|<\/p>\s*<p>\s*)?/g;

/**
 * Gives every combat trick the same heading, naming the feat it depends on. A
 * trick works only for a character with Combat Stamina (Pathfinder Unchained),
 * and upstream heads it a dozen ways, none of which say so.
 */
function labelCombatTrick(html: string): string {
  return html
    .replace(COMBAT_TRICK_H_RE, `${COMBAT_TRICK_HEADING}<p>`)
    .replace(
      COMBAT_TRICK_BOLD_RE,
      (_, opener: string) => `${opener === "<p>" ? "" : "</p>"}${COMBAT_TRICK_HEADING}<p>`,
    );
}

export function transformFeat(doc: RawDoc, resolveUuid: UuidResolver): Feat {
  const sys = (doc.system ?? {}) as Record<string, unknown>;
  const desc = sys.description as Record<string, unknown> | undefined;
  // Prereq parsing needs the raw `@UUID[...]{Name}` markup to detect feat
  // refs (see prereqs.ts's extractFeatRefs) — resolve it to plain text only
  // for the description shown to the user, after prereqs are parsed.
  const rawDescValue = typeof desc?.value === "string" ? desc.value : undefined;
  const description = descriptionValue(sys, resolveUuid);

  return {
    id: doc._id,
    name: doc.name,
    uuid: makeUuid("feats", doc._id),
    description: description === undefined ? undefined : labelCombatTrick(description),
    sources: normalizeSources(sys.sources),
    subType: typeof sys.subType === "string" ? sys.subType : undefined,
    tags: asStringArray(sys.tags),
    prerequisites: parsePrerequisites(rawDescValue, resolveUuid),
    // `normalizeUses` also captures a `source` field (class features only, in
    // practice) — no vendored feat currently sets it, and `Feat.uses` doesn't
    // declare the field, so it's structurally dropped here even if a future
    // data update ever added one.
    uses: normalizeUses(sys.uses),
  };
}
