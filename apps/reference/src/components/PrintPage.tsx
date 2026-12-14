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
import {
  CARD_SIZES,
  CARD_SIZE_SPECS,
  isCardSize,
  pageRule,
  paperStyle,
  planCards,
  printRefKey,
  printRefLabel,
  resolveCardSize,
  type PrintRef,
} from "../model/printPlan.js";
import { markPrintReturn, readPrintOrigin } from "../model/printReturn.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { conditionNames } from "./ConditionView.js";
import { PrintCard, printCardTitle } from "./PrintCard.js";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; key: string; entry: AnyEntry | null }
  | { status: "error"; key: string; message: string };

/** Where Back goes when the print URL was opened fresh (a new tab or a pasted link). */
function fallbackHref(ref: PrintRef): string {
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

  const collection = ref.kind === "summon" ? "monsters" : ref.collection;
  const id = ref.kind === "summon" ? ref.creature : ref.id;
  const key = printRefKey(ref);
  const [loaded, setLoaded] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let live = true;
    setLoaded({ status: "loading" });
    loadEntry(index, collection, id).then(
      (entry) => {
        if (live) setLoaded({ status: "ready", key, entry });
      },
      (err: unknown) => {
        if (!live) return;
        setLoaded({
          status: "error",
          key,
          message: err instanceof Error ? err.message : String(err),
        });
      },
    );
    return () => {
      live = false;
    };
  }, [index, collection, id, key]);

  // A hash-only navigation renders the new ref before its shard arrives; an
  // entry stamped with the previous ref is still loading, whatever it says.
  const state: LoadState =
    loaded.status !== "loading" && loaded.key !== key ? { status: "loading" } : loaded;

  const plan = planCards([ref], () => (state.status === "ready" ? state.entry : null));
  const title = state.status === "ready" && state.entry ? printCardTitle(ref, state.entry) : null;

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
    state.status === "loading" ? (
      <p className="notice print-notice">Loading…</p>
    ) : state.status === "error" ? (
      <p className="notice is-error print-notice">Could not load that entry: {state.message}</p>
    ) : plan.cards.length === 0 ? (
      <div className="print-paper print-miss">
        <p>
          Nothing to print: {plan.misses.map(printRefLabel).join("; ")}{" "}
          {plan.misses.length === 1 ? "was" : "were"} not found.
        </p>
        <p>
          <a href={backHref} onClick={back}>
            Go back
          </a>
        </p>
      </div>
    ) : (
      plan.cards.map((planned) => (
        <PrintCard
          key={printRefKey(planned.ref)}
          printRef={planned.ref}
          entry={planned.entry}
          index={index}
          names={names}
        />
      ))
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
