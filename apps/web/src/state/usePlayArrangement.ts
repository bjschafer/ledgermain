/**
 * The player's own order for Play's panels. A device preference like text size,
 * so it lives in localStorage rather than the character. Nothing is stored
 * until something moves, which leaves everyone else on the current default.
 */
import { useCallback, useState } from "react";

import {
  isDefaultArrangement,
  readArrangement,
  type PlayArrangement,
} from "../model/playArrangement.js";

const STORAGE_KEY = "lm:playArrangement";

function readStorage(): PlayArrangement {
  try {
    return readArrangement(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return readArrangement(null);
  }
}

export function usePlayArrangement(): [PlayArrangement, (next: PlayArrangement) => void] {
  const [arrangement, setState] = useState<PlayArrangement>(readStorage);

  const setArrangement = useCallback((next: PlayArrangement) => {
    setState(next);
    try {
      if (isDefaultArrangement(next)) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked or full: the arrangement still holds until reload */
    }
  }, []);

  return [arrangement, setArrangement];
}
