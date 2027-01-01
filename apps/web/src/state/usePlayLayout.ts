/**
 * Whether Play opens a third column on wide screens. A device preference like
 * text size, so it lives in localStorage rather than the character. The
 * breakpoint itself is CSS (`.app--wide` in shell.css): below it both choices
 * look the same.
 */
import { useCallback, useState } from "react";

const STORAGE_KEY = "lm:playLayout";

export const PLAY_LAYOUTS = ["wide", "two-column"] as const;
export type PlayLayout = (typeof PLAY_LAYOUTS)[number];

export const PLAY_LAYOUT_LABEL: Record<PlayLayout, string> = {
  wide: "Use the full width (default)",
  "two-column": "Always two columns",
};

function readStorage(): PlayLayout {
  try {
    return localStorage.getItem(STORAGE_KEY) === "two-column" ? "two-column" : "wide";
  } catch {
    return "wide";
  }
}

export function usePlayLayout(): [PlayLayout, (layout: PlayLayout) => void] {
  const [layout, setLayoutState] = useState<PlayLayout>(readStorage);

  const setLayout = useCallback((next: PlayLayout) => {
    setLayoutState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage blocked or full: the choice still holds until reload */
    }
  }, []);

  return [layout, setLayout];
}
