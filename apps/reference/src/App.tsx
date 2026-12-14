import { lazy, Suspense, useEffect, useState } from "react";

import { CollectionPage } from "./components/CollectionPage.js";
import { DetailPage } from "./components/DetailPage.js";
import { FeedbackButton } from "./components/FeedbackButton.js";
import { SavedNotice } from "./components/SavedNotice.js";
import { SavedPage } from "./components/SavedPage.js";
import { SearchPage } from "./components/SearchPage.js";
import { SummonPage } from "./components/SummonPage.js";
import { WhatsNewPage } from "./components/WhatsNewPage.js";
import { loadIndex } from "./data/loader.js";
import { useHashRoute } from "./hooks/useHashRoute.js";
import { useSearchState } from "./hooks/useSearchState.js";
import { readCollectionOrigin } from "./model/searchHistory.js";
import { readOrigin } from "./model/summonOrigin.js";
import type { RefIndex } from "./shared/indexCodec.js";

/** The paper view is its own chunk: a reader who never prints never downloads it. */
const PrintPage = lazy(() =>
  import("./components/PrintPage.js").then((module) => ({ default: module.PrintPage })),
);

export function App() {
  const { route, navigation, historyState } = useHashRoute();
  const onWhatsNew = route.kind === "whats-new";
  const [index, setIndex] = useState<RefIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = useSearchState(route);

  useEffect(() => {
    if (onWhatsNew) return;
    let live = true;
    loadIndex().then(
      (loaded) => live && setIndex(loaded),
      (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [onWhatsNew]);

  const inRules = route.kind === "detail" && route.collection === "rules";

  // The print route is the paper view alone: no header, footer, feedback, or nav.
  if (route.kind === "print") {
    return (
      <Suspense fallback={<p className="notice print-notice">Preparing the print view…</p>}>
        {error ? (
          <p className="notice is-error print-notice">
            Could not load the reference index: {error}
          </p>
        ) : !index ? (
          <p className="notice print-notice">Loading the reference index…</p>
        ) : (
          <PrintPage index={index} route={route} historyState={historyState} />
        )}
      </Suspense>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <a className="app-title" href="#/">
          <span className="app-wordmark">
            Ledger<span>main</span>
          </span>
          <span className="app-title-sub">Pathfinder 1e Reference</span>
        </a>
        <nav className="app-nav" aria-label="Reference">
          <a
            href={search.returnHref}
            onClick={search.returnToSearch}
            aria-current={
              route.kind === "search"
                ? "page"
                : route.kind === "detail" && !inRules
                  ? "location"
                  : undefined
            }
          >
            Search
          </a>
          <a
            href="#/rules"
            aria-current={route.kind === "rules" ? "page" : inRules ? "location" : undefined}
          >
            Rules
          </a>
          <a href="#/summon" aria-current={route.kind === "summon" ? "page" : undefined}>
            Summons
          </a>
          <a href="#/saved" aria-current={route.kind === "saved" ? "page" : undefined}>
            Saved
          </a>
        </nav>
      </header>

      <main className="app-main">
        <SavedNotice />
        {route.kind === "whats-new" ? (
          <WhatsNewPage />
        ) : (
          <>
            {error && (
              <p className="notice is-error">Could not load the reference index: {error}</p>
            )}
            {!error && !index && <p className="notice">Loading the reference index…</p>}
            {index &&
              (route.kind === "detail" ? (
                <DetailPage
                  index={index}
                  collection={route.collection}
                  id={route.id}
                  section={route.section}
                  cl={route.cl}
                  search={search}
                  collectionOrigin={readCollectionOrigin(historyState)}
                />
              ) : route.kind === "rules" ? (
                <DetailPage index={index} collection="rules" id={index.rulesRoot} search={search} />
              ) : route.kind === "summon" ? (
                <SummonPage
                  index={index}
                  route={route}
                  origin={readOrigin(historyState)}
                  collectionOrigin={readCollectionOrigin(historyState)}
                />
              ) : route.kind === "saved" ? (
                route.collectionId === undefined ? (
                  <SavedPage index={index} />
                ) : (
                  <CollectionPage key={route.collectionId} index={index} id={route.collectionId} />
                )
              ) : (
                <SearchPage key={navigation} index={index} search={search} />
              ))}
          </>
        )}
      </main>

      <footer className="app-footer">
        <div>
          Game content under the{" "}
          <a href="OGL.txt" target="_blank" rel="noreferrer">
            OGL
          </a>{" "}
          and Paizo&apos;s Community Use Policy; see the{" "}
          <a href="NOTICE.md" target="_blank" rel="noreferrer">
            notice
          </a>
          .
          {!onWhatsNew && index && (
            <div className="app-version">
              Data: PF1 v{index.meta.dataVersion.split("+")[0]} · content{" "}
              {index.meta.contentVersion}
            </div>
          )}
        </div>
        <span className="app-footer-actions">
          <a href="#/whats-new" aria-current={onWhatsNew ? "page" : undefined}>
            What&apos;s New
          </a>
          <FeedbackButton />
          <a href="https://ledgermain.app" target="_blank" rel="noreferrer">
            Ledgermain tracker →
          </a>
        </span>
      </footer>
    </div>
  );
}
