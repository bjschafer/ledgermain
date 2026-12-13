import { useMemo } from "react";

import { deriveResourcePools, type DerivedResourcePool } from "@pf1/engine";

import { isImmuneToNonlethal } from "../../model/hp.js";
import {
  drainResource,
  restorePool,
  restoreResource,
  spendPool,
  syncDerivedPools,
} from "../../model/resources.js";
import type { BuilderProps } from "../builder/types.js";

/**
 * The derived pools and the spend/restore handlers shared by the Resources
 * panel and the Pinned strip, so a pinned pool goes through the identical
 * transition (Burn's nonlethal included) as its full row.
 */
export function useResourceActions({
  doc,
  sheet,
  refData,
  update,
}: Pick<BuilderProps, "doc" | "sheet" | "refData" | "update">) {
  const derived = useMemo(
    () => deriveResourcePools(doc, refData, sheet.abilities, sheet.abilityDCs),
    [doc, refData, sheet.abilities, sheet.abilityDCs],
  );
  // A pool that damages its owner to use (the kineticist's Burn) moves hit
  // points as well as its counter — see `spendPool`. Manual pools never do.
  const immuneToNonlethal = isImmuneToNonlethal(sheet);
  const spendAmount = (pool: DerivedResourcePool, n: number) =>
    update((d) => spendPool(syncDerivedPools(d, derived), pool, n, { immuneToNonlethal }));
  return {
    derived,
    drain: (pool: DerivedResourcePool) => spendAmount(pool, 1),
    restore: (pool: DerivedResourcePool) =>
      update((d) => restorePool(syncDerivedPools(d, derived), pool, 1)),
    spendAmount,
    drainManual: (id: string) => update((d) => drainResource(syncDerivedPools(d, derived), id, 1)),
    restoreManual: (id: string) =>
      update((d) => restoreResource(syncDerivedPools(d, derived), id, 1)),
  };
}
