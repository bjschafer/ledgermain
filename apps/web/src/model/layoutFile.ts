/**
 * The layout choices a player can carry to another device or hand to someone
 * else, as a small JSON file. Text size stays out: it suits a screen, not a
 * person.
 */
import type { PlayLayout } from "../state/usePlayLayout.js";
import type { SheetSide } from "../state/useSheetSide.js";
import { readArrangement, type PlayArrangement } from "./playArrangement.js";

export interface LayoutChoices {
  arrangement: PlayArrangement;
  playLayout: PlayLayout;
  sheetSide: SheetSide;
}

/** Present in every layout file, and how one is told from a character export. */
const MARKER = "ledgermainLayout";

export const LAYOUT_FILENAME = "play-layout.ledgermain.json";

export function layoutFileJson(layout: LayoutChoices): string {
  return JSON.stringify({ [MARKER]: 1, ...layout }, null, 2);
}

export function isLayoutFile(parsed: unknown): parsed is Record<string, unknown> {
  return typeof parsed === "object" && parsed !== null && MARKER in parsed;
}

/** Throws with a player-readable message when `text` isn't a layout file. */
export function parseLayoutFile(text: string): LayoutChoices {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!isLayoutFile(parsed)) {
    throw new Error(
      "That isn't a Ledgermain layout file. To bring in a character, use Export / Import further down.",
    );
  }
  return {
    arrangement: readArrangement(parsed.arrangement),
    playLayout: parsed.playLayout === "two-column" ? "two-column" : "wide",
    sheetSide: parsed.sheetSide === "left" ? "left" : "right",
  };
}
