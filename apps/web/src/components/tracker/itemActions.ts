import {
  restoreItem,
  restoreItemLine,
  spendItem,
  spendItemLine,
  type PlayItem,
} from "../../model/playItems.js";
import type { BuilderProps } from "../builder/types.js";

/** Spend/restore one consumable, with its session-log line; shared by the Items panel and the Pinned strip. */
export function itemActions(update: BuilderProps["update"]) {
  return {
    spend: (item: PlayItem) =>
      update((d) => spendItem(d, item), {
        logAs: { text: spendItemLine(item), tone: "neutral", kind: "item" },
      }),
    restore: (item: PlayItem) =>
      update((d) => restoreItem(d, item), {
        logAs: { text: restoreItemLine(item), tone: "neutral", kind: "item" },
      }),
  };
}
