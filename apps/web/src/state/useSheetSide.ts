/**
 * Which side of the page the character sheet column sits on. A device
 * preference like text size, so it lives in localStorage rather than the
 * character. Only matters while the sheet has a column: on a phone it opens
 * from a button instead.
 */
import { useCallback, useState } from "react";

const STORAGE_KEY = "lm:sheetSide";

export const SHEET_SIDES = ["right", "left"] as const;
export type SheetSide = (typeof SHEET_SIDES)[number];

export const SHEET_SIDE_LABEL: Record<SheetSide, string> = {
  right: "Sheet on the right (default)",
  left: "Sheet on the left",
};

function readStorage(): SheetSide {
  try {
    return localStorage.getItem(STORAGE_KEY) === "left" ? "left" : "right";
  } catch {
    return "right";
  }
}

export function useSheetSide(): [SheetSide, (side: SheetSide) => void] {
  const [side, setSideState] = useState<SheetSide>(readStorage);

  const setSide = useCallback((next: SheetSide) => {
    setSideState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage blocked or full: the choice still holds until reload */
    }
  }, []);

  return [side, setSide];
}
