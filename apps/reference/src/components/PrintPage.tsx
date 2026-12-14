/**
 * The paper view: `#/print/...` replaces the app shell with one card per entry,
 * a no-print toolbar, and an `@page` rule for the chosen paper. The chunk is
 * lazy-loaded from `App.tsx` so readers who never print pay only the stub.
 */

import { useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from "react";

import { loadEntry, type AnyEntry } from "../data/loader.js";
import {
  detailHref,
  isPlainClick,
  printHref,
  replaceHash,
  summonHref,
  type Route,
} from "../hooks/useHashRoute.js";
import { useSaved } from "../hooks/useSaved.js";
import {
  CARD_SIZES,
  CARD_SIZE_SPECS,
  isCardSize,
  pageRule,
  paperStyle,
  planCards,
  printRefForSaved,
  printRefKey,
  printRefLabel,
  resolveCardSize,
  type PrintRef,
  type PrintTarget,
} from "../model/printPlan.js";
import { markPrintReturn, readPrintOrigin } from "../model/printReturn.js";
import { collectionHref, findCollection, resolveSavedRef } from "../model/savedStore.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { conditionNames } from "./ConditionView.js";
import { PrintCard, printCardTitle, SummonRosterCard } from "./PrintCard.js";

interface PrintRequest {
  ref: PrintRef | null;
  label: string;
}

type LoadedEntry = AnyEntry | "roster";

/** Where Back goes when the print URL was opened fresh (a new tab or a pasted link). */
function fallbackHref(ref: PrintTarget): string {
  if (ref.kind === "collection") return collectionHref(ref.id);
  if (ref.kind === "summon") {
    return summonHref(ref.spell, ref.level, {
      feats: [...ref.feats],
      template: ref.template,
      creature: ref.creature,
      cl: ref.cl,
      evo: [...ref.evo],
    });
  }
  return detailHref(ref.collection, ref.id, ref.collection === "rules" ? ref.section : undefined);
}

export function PrintPage({
  index,
  route,
  historyState,
}: {
  index: RefIndex;
  route: Extract<Route, { kind: "print" }>;
  historyState: unknown;
}) {
  const ref = route.ref;
  const card = resolveCardSize(ref, route.card);
  const spec = CARD_SIZE_SPECS[card];
  const origin = readPrintOrigin(historyState);
  const names = useMemo(() => conditionNames(index.entries), [index]);

  const { data } = useSaved();
  const collection = ref.kind === "collection" ? findCollection(data, ref.id) : undefined;
  const savedEntries = collection?.entries;
  const requests = useMemo<PrintRequest[]>(() => {
    if (ref.kind !== "collection") return [{ ref, label: printRefLabel(ref) }];
    return (savedEntries ?? []).map((saved) => {
      const resolved = resolveSavedRef(index, saved);
      return {
        ref: printRefForSaved(saved),
        label: resolved.context ? `${resolved.name} (${resolved.context})` : resolved.name,
      };
    });
  }, [index, ref, savedEntries]);
  const key = printHref(ref);
  const [loaded, setLoaded] = useState<{
    key: string;
    savedEntries: typeof savedEntries;
    entries: Map<string, PromiseSettledResult<LoadedEntry | null>>;
  } | null>(null);

  useEffect(() => {
    let live = true;
    const jobs = new Map<string, Promise<LoadedEntry | null>>();
    for (const { ref } of requests) {
      if (ref === null) continue;
      const id = printRefKey(ref);
      if (jobs.has(id)) continue;
      jobs.set(
        id,
        ref.kind === "entry"
          ? loadEntry(index, ref.collection, ref.id)
          : ref.creature
            ? loadEntry(index, "monsters", ref.creature)
            : Promise.resolve("roster"),
      );
    }
    void Promise.allSettled(jobs.values()).then((results) => {
      if (!live) return;
      setLoaded({
        key,
        savedEntries,
        entries: new Map([...jobs.keys()].map((id, i) => [id, results[i]!])),
      });
    });
    return () => {
      live = false;
    };
  }, [index, key, requests, savedEntries]);

  const results =
    loaded?.key === key && loaded.savedEntries === savedEntries ? loaded.entries : null;
  const refs = requests.flatMap(({ ref }) => (ref ? [ref] : []));
  const plan = planCards(refs, (ref) => {
    const result = results?.get(printRefKey(ref));
    return result?.status === "fulfilled" ? result.value : null;
  });
  const misses = results
    ? requests.flatMap(({ ref, label }) => {
        const result = ref && results.get(printRefKey(ref));
        return result?.status === "fulfilled" && result.value !== null ? [] : [label];
      })
    : [];
  const first = plan.cards[0];
  const title =
    collection?.name ??
    (first && first.entry !== "roster" ? printCardTitle(first.ref, first.entry) : null);

  useEffect(() => {
    const previous = document.title;
    if (title) document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);

  const backHref = origin?.href ?? fallbackHref(ref);

  function back(event: MouseEvent<HTMLAnchorElement>): void {
    if (!origin || !isPlainClick(event)) return;
    event.preventDefault();
    markPrintReturn(origin);
    window.history.back();
  }

  const body =
    ref.kind === "collection" && !collection ? (
      <p className="notice print-notice">That collection is not on this device.</p>
    ) : results === null ? (
      <p className="notice print-notice">Loading…</p>
    ) : (
      <>
        {misses.length > 0 && (
          <p className="notice print-notice no-print" role="status">
            Could not print: {misses.join("; ")}.
          </p>
        )}
        {plan.cards.length === 0 && <p className="notice print-notice">Nothing to print.</p>}
        {plan.cards.map(({ ref, entry }) =>
          entry === "roster" && ref.kind === "summon" ? (
            <SummonRosterCard key={printHref(ref)} printRef={ref} />
          ) : entry !== "roster" ? (
            <PrintCard
              key={printHref(ref)}
              printRef={ref}
              entry={entry}
              index={index}
              names={names}
            />
          ) : null,
        )}
      </>
    );

  return (
    <div className="print-route" style={paperStyle(card) as CSSProperties}>
      <style>{pageRule(card)}</style>
      <div className="print-toolbar no-print">
        <a className="print-back" href={backHref} onClick={back}>
          ← Back
        </a>
        <label className="print-size">
          Card size
          <select
            value={card}
            onChange={(event) => {
              const next = event.target.value;
              if (isCardSize(next)) replaceHash(printHref(ref, next), window.history.state);
            }}
          >
            {CARD_SIZES.map((size) => (
              <option key={size} value={size}>
                {CARD_SIZE_SPECS[size].label}
              </option>
            ))}
          </select>
          <span className="print-size-dims">
            {spec.width} × {spec.height}
          </span>
        </label>
        <button
          type="button"
          className="print-go"
          disabled={plan.cards.length === 0}
          onClick={() => {
            // Metrics from a fallback face can move a page break; print only
            // once the webfonts the card asks for have settled.
            void document.fonts.ready.then(() => window.print());
          }}
        >
          Print / Save PDF
        </button>
      </div>
      <div className="print-pages">{body}</div>
    </div>
  );
}
