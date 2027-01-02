/**
 * The vendored RefData for the Reference-site link builders
 * (`model/referenceLinks.ts`), which need the whole spell/feat/gear catalog to
 * name an entry's slug, and for spell details that quote the spell they are
 * written against. A context for the reason `state/spellBonuses.tsx` is
 * one: spell rows render dozens of layers below anything holding RefData.
 * Outside the provider (the read-only shared sheet, print) it is null and
 * neither the links nor the quoted spells render.
 */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import type { RefData } from "@pf1/schema";

const LinkRefDataContext = createContext<RefData | null>(null);

export function LinkRefDataProvider({
  refData,
  children,
}: {
  refData: RefData;
  children: ReactNode;
}) {
  return <LinkRefDataContext.Provider value={refData}>{children}</LinkRefDataContext.Provider>;
}

export function useLinkRefData(): RefData | null {
  return useContext(LinkRefDataContext);
}
