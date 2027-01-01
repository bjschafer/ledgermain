import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { CharacterDoc } from "@pf1/schema";

import { defaultLocation, type Mode } from "./model/appLocation.js";
import {
  hasUnseenEntries,
  initChangelogSeen,
  LATEST_ENTRY_ID,
  markChangelogSeen,
} from "./model/changelog.js";

import { attentionTotal } from "./model/buildSections.js";
import { toggleDamageMode } from "./model/doc.js";
import { togglePin, type PinTarget } from "./model/pins.js";
import { getWelcomeDismissed, shouldShowWelcome } from "./model/welcome.js";
import { useAttentionBadges } from "./components/builder/BuildNav.js";
import type { BuilderProps } from "./components/builder/types.js";
import { CharacterSwitcher } from "./components/CharacterSwitcher.js";
import { Dialog } from "./components/Dialog.js";
import { FeedbackButton } from "./components/FeedbackButton.js";
import { FloatingControls } from "./components/FloatingControls.js";
import { LocalCopyNotice } from "./components/LocalCopy.js";
import { ReferenceLink } from "./components/ReferenceLink.js";
import { ScrollTopButton } from "./components/ScrollTopButton.js";
import { Sheet } from "./components/Sheet.js";
import { SyncBanner, SyncStatus } from "./components/SyncStatus.js";
import { ToastHost } from "./components/ToastHost.js";
import { Welcome } from "./components/Welcome.js";
import { PlayNav } from "./components/tracker/PlayNav.js";
import { StatStrip } from "./components/tracker/StatStrip.js";
import { Tracker } from "./components/tracker/Tracker.js";
import type { LayoutChoices } from "./model/layoutFile.js";
import type { PlayArrangement } from "./model/playArrangement.js";
import { getRefDataProgress, subscribeRefDataProgress } from "./refdata/loader.js";
import { RollDataProvider } from "./state/rollData.js";
import { LinkRefDataProvider } from "./state/linkRefData.js";
import { SpellBonusesProvider } from "./state/spellBonuses.js";
import { prefersReducedMotion } from "./state/motion.js";
import { requestJump, useJumpRequest, type JumpRequest } from "./state/navigation.js";
import { expandPanelsIn } from "./state/panelExpand.js";
import { requestPersistenceQuietly } from "./state/storageSafety.js";
import { loadChunk } from "./state/loadChunk.js";
import { useAppLocation } from "./state/useAppLocation.js";
import { useCharacter } from "./state/useCharacter.js";
import { NARROW_LAYOUT_QUERY, useMediaQuery } from "./state/useMediaQuery.js";
import { usePlayArrangement } from "./state/usePlayArrangement.js";
import { usePlayLayout } from "./state/usePlayLayout.js";
import { useSheetSide } from "./state/useSheetSide.js";
import { useTextSize, type TextSize } from "./state/useTextSize.js";

/**
 * Build, Settings and Print are mutually exclusive with the tracker and none
 * of them is what a player opens at the table, so each is a chunk of its own
 * and Play alone ships in the initial download. The trees are named exports,
 * hence the `.then` shim: `lazy` wants a module whose default is the
 * component.
 */
const BuildMode = lazy(() =>
  loadChunk(() => import("./components/BuildMode.js")).then((m) => ({ default: m.BuildMode })),
);
const SettingsMode = lazy(() =>
  loadChunk(() => import("./components/SettingsMode.js")).then((m) => ({
    default: m.SettingsMode,
  })),
);
const PrintView = lazy(() =>
  loadChunk(() => import("./components/PrintView.js")).then((m) => ({ default: m.PrintView })),
);

/** Held between "reference data is still loading" and "a mode chunk is still loading". */
function LoadingScreen() {
  const progress = useSyncExternalStore(subscribeRefDataProgress, getRefDataProgress);
  const percent = Math.round(progress * 100);
  return (
    <div className="state-screen">
      <div>
        <div className="glyph">✦</div>
        <p>Unrolling the compendium…</p>
        <div
          className="load-progress"
          role="progressbar"
          aria-label="Loading the rules"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div className="load-progress-fill" style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
    </div>
  );
}

/**
 * A mode's Suspense fallback. Fills *both* of the grid slots the mode tree
 * occupies (rail, column), so the sheet column doesn't slide a track over for
 * the frames a chunk is in flight.
 */
function ModeFallback() {
  return (
    <>
      <div />
      <div className="build-col">
        <LoadingScreen />
      </div>
    </>
  );
}

/**
 * Whether to dot the Settings tab, and the bookkeeping that clears it.
 *
 * Decided from `LATEST_ENTRY_ID` alone, synchronously, so the entries
 * themselves stay in the Settings chunk and nothing here waits on a fetch.
 * Held until the sheet is up: nobody is looking for the dot on a screen that
 * hasn't drawn a character yet.
 */
function useChangelogCue(mode: Mode | undefined, ready: boolean): boolean {
  const [unseen, setUnseen] = useState(false);

  useEffect(() => {
    if (!ready) return;
    setUnseen(hasUnseenEntries(LATEST_ENTRY_ID, initChangelogSeen(LATEST_ENTRY_ID)));
  }, [ready]);

  // Opening Settings *is* seeing the list — the newest entries render inline
  // at the top of the What's New panel, so there's nothing further to click.
  useEffect(() => {
    if (mode !== "settings" || !unseen) return;
    markChangelogSeen(LATEST_ENTRY_ID);
    setUnseen(false);
  }, [mode, unseen]);

  return unseen;
}

/**
 * Aggregate "unfinished business" cue on the Build mode tab — the sum of the
 * section badges BuildNav shows (unassigned ability increases, open skill
 * ranks/feat slots, unpicked exploits). Dim/informational badges (traits)
 * don't count; the tab cue only fires for things the player almost certainly
 * wants to spend. Rendered from Play/Settings too, so a level-up's new budget
 * is visible without switching to Build first.
 */
function BuildTabBadge(props: Pick<BuilderProps, "doc" | "sheet" | "refData">) {
  const badges = useAttentionBadges(props);
  const count = attentionTotal(badges);
  if (count === 0) return null;
  return (
    <span className="mode-tab-badge" title={`${count} unspent build choices`}>
      {count}
    </span>
  );
}

const MODE_TABS = [
  { id: "build", label: "Build" },
  { id: "play", label: "Play" },
  { id: "settings", label: "Settings" },
] as const;

export function App() {
  const store = useCharacter();
  const {
    location,
    initial: initialLocation,
    setMode,
    setSection,
  } = useAppLocation(store.doc ? defaultLocation(store.doc) : null);
  // Undefined only while the character loads with no fragment to go on.
  const mode = location?.mode;
  const [printOpen, setPrintOpen] = useState(false);
  const [textSize, setTextSize] = useTextSize();
  const [playLayout, setPlayLayout] = usePlayLayout();
  // Held here, above Print, so an Undo toast still reaches the page after a trip there and back.
  const [sheetSide, setSheetSide] = useSheetSide();
  const [arrangement, setArrangement] = usePlayArrangement();
  const onLayoutChange = useCallback(
    (next: LayoutChoices) => {
      setArrangement(next.arrangement);
      setPlayLayout(next.playLayout);
      setSheetSide(next.sheetSide);
    },
    [setArrangement, setPlayLayout, setSheetSide],
  );
  const changelogUnseen = useChangelogCue(mode, store.status === "ready");
  const jumpTarget = useJumpTarget(setMode);
  // Decided once from the URL as it arrived: our own fragment replaces it as soon as the app settles.
  const [arrivedHash] = useState(() => window.location.hash);
  const [welcomeAnswered, setWelcomeAnswered] = useState(false);
  const welcomeOpen =
    !welcomeAnswered &&
    store.status === "ready" &&
    shouldShowWelcome({
      firstVisit: store.firstVisit,
      dismissed: getWelcomeDismissed(),
      hash: arrivedHash,
    });

  // Browsers judge the request by how much the site is used, so a first visit is too early.
  const returning = store.status === "ready" && !store.firstVisit;
  useEffect(() => {
    if (returning) requestPersistenceQuietly();
  }, [returning]);

  if (printOpen && store.doc && store.sheet && store.refData) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <PrintView
          doc={store.doc}
          sheet={store.sheet}
          refData={store.refData}
          onClose={() => setPrintOpen(false)}
        />
      </Suspense>
    );
  }

  return (
    <div className={playLayout === "wide" ? "app app--wide" : "app"}>
      {welcomeOpen && store.refData && store.doc && (
        <Welcome
          refData={store.refData}
          activeId={store.doc.id}
          onSwitch={store.switchCharacter}
          onImport={store.importCharacter}
          onClose={(destination) => {
            setWelcomeAnswered(true);
            setMode(destination);
            requestAnimationFrame(() =>
              document.getElementById(`mode-tab-${destination}`)?.focus(),
            );
          }}
        />
      )}
      <ToastHost />
      <header className="masthead masthead--workbench">
        <div className="masthead-brand">
          <div className="wordmark">
            Ledger<span className="gilt">main</span>
          </div>
          <div className="tagline">Pathfinder 1e</div>
        </div>
        <div
          className="mode-tabs"
          role="tablist"
          aria-label="Mode"
          onKeyDown={(event) => {
            const tabs = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]"),
            );
            const index = tabs.findIndex((tab) => tab === event.target);
            if (index < 0) return;
            let next: number;
            switch (event.key) {
              case "ArrowLeft":
                next = (index + tabs.length - 1) % tabs.length;
                break;
              case "ArrowRight":
                next = (index + 1) % tabs.length;
                break;
              case "Home":
                next = 0;
                break;
              case "End":
                next = tabs.length - 1;
                break;
              default:
                return;
            }
            event.preventDefault();
            tabs[next]?.focus();
          }}
        >
          {MODE_TABS.map(({ id, label }) => (
            <button
              key={id}
              id={`mode-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={mode === id}
              aria-controls="mode-panel"
              tabIndex={(mode ?? "build") === id ? 0 : -1}
              className="mode-tab"
              onClick={() => setMode(id)}
            >
              {label}
              {id === "build" &&
              store.status === "ready" &&
              store.doc &&
              store.sheet &&
              store.refData ? (
                <BuildTabBadge doc={store.doc} sheet={store.sheet} refData={store.refData} />
              ) : null}
              {id === "settings" && changelogUnseen ? (
                <span className="mode-tab-dot" title="Something new since your last visit" />
              ) : null}
            </button>
          ))}
        </div>
        <div className="masthead-tools">
          <div className="masthead-utilities">
            <ReferenceLink />
            <FeedbackButton mode={mode ?? "loading"} doc={store.doc} />
            <SyncStatus
              status={store.syncStatus}
              onSignIn={() => void store.signIn()}
              onSignOut={() => void store.signOut()}
            />
          </div>
          {store.doc && (
            <CharacterSwitcher
              characters={store.characters}
              activeId={store.doc.id}
              disabled={store.actionPending}
              onSwitch={(id) => void store.switchCharacter(id)}
              onCreate={() => void store.createCharacter()}
            />
          )}
        </div>
        {store.actionError && (
          <button
            type="button"
            className="action-error"
            onClick={store.clearActionError}
            title="Dismiss"
          >
            ⚠ {store.actionError}
          </button>
        )}
      </header>

      <SyncBanner
        status={store.syncStatus}
        onSignIn={() => void store.signIn()}
        onResolveConflict={(action) => void store.resolveConflict(action)}
        refData={store.refData}
      />
      {store.status === "ready" && store.doc && (
        <LocalCopyNotice
          doc={store.doc}
          status={store.syncStatus}
          onSignIn={() => void store.signIn()}
        />
      )}

      <main>
        <div
          id="mode-panel"
          role="tabpanel"
          aria-labelledby={mode ? `mode-tab-${mode}` : undefined}
        >
          {store.status === "loading" && <LoadingScreen />}

          {store.status === "error" && (
            <div className="state-screen">
              <div>
                <div className="glyph">⚠</div>
                <p>Couldn't load reference data.</p>
                <p className="hint">{store.error}</p>
              </div>
            </div>
          )}

          {store.status === "ready" && mode && store.doc && store.sheet && store.refData && (
            <Workbench
              mode={mode}
              restoreSection={initialLocation?.section}
              jumpTarget={jumpTarget}
              onActiveSection={setSection}
              doc={store.doc}
              sheet={store.sheet}
              refData={store.refData}
              update={store.update}
              undoLast={store.undoLast}
              canUndo={store.canUndo}
              undoNextLineId={store.undoNextLineId}
              sessionLog={store.sessionLog}
              onClearSessionLog={store.clearSessionLog}
              onImportCharacter={(doc) => void store.importCharacter(doc)}
              onResetAll={() => void store.resetAll()}
              onDeleteCharacter={(id) => void store.deleteCharacter(id)}
              onSignOut={() => void store.signOut()}
              actionPending={store.actionPending}
              onOpenPrint={() => setPrintOpen(true)}
              textSize={textSize}
              onTextSizeChange={setTextSize}
              layout={{ arrangement, playLayout, sheetSide }}
              onLayoutChange={onLayoutChange}
              onArrangementChange={setArrangement}
            />
          )}
        </div>
      </main>
    </div>
  );
}

/**
 * Turn a `state/navigation.ts` jump request into a mode switch plus a section
 * to scroll to. The mode switch happens here, where the router lives; the
 * scroll waits on `SectionJump` inside the Suspense boundary, because a jump
 * out of Play into Build is also a lazy chunk that hasn't downloaded yet and
 * there is nothing to scroll to until it has.
 *
 * Returns the request itself rather than just its section id so a second jump
 * to the same place still moves the reader (the ids differ).
 */
function useJumpTarget(setMode: (mode: Mode) => void): JumpRequest | null {
  const request = useJumpRequest();
  useEffect(() => {
    if (request) setMode(request.mode);
  }, [request, setMode]);
  return request;
}

/**
 * Scroll to a jump request's section once the mode it lives in has painted.
 * Sibling of `SectionRestore` and for the same reason: both wait on the mode
 * chunk, and both give the panels a frame to lay out before measuring. Unlike
 * the restore, this one animates — the reader asked to be taken somewhere, and
 * the movement is what tells them they went.
 */
function SectionJump({ request, mode }: { request: JumpRequest | null; mode: Mode }) {
  // The request renders once before the mode switch it asks for, so the
  // scroll waits for that mode; a later return to the mode must not replay it.
  const target = request?.mode === mode ? request : null;
  const done = useRef<number | null>(null);

  useEffect(() => {
    if (!target?.section || done.current === target.id) return;
    const { id, section } = target;
    let cancelled = false;
    // Open a collapsed target before the frames below measure the page: a
    // jump requested from inside a panel header (the round control's expiry
    // line) would otherwise land on that panel's closed header.
    expandPanelsIn(section);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (cancelled) return;
        const el = document.getElementById(section);
        if (!el) return;
        done.current = id;
        el.scrollIntoView({
          block: "start",
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [target]);

  return null;
}

/**
 * Scroll back to the section this page load asked for, once. The panels all
 * commit in a single render, so one frame to lay them out and a second for
 * anything that sizes itself off that layout is enough; nothing here retries,
 * because a target that isn't in the DOM by then belongs to a tab the reader
 * isn't in.
 *
 * Rendered as a component, and from *inside* the mode's Suspense boundary, so
 * a cold load straight into Build starts counting those frames when the mode's
 * chunk paints rather than when the shell does. The `restored` ref is what
 * keeps a later mode switch (which re-suspends the boundary and so re-runs
 * this effect) from yanking the reader back.
 */
function SectionRestore({ sectionId }: { sectionId: string | undefined }) {
  useRestoreSection(sectionId);
  return null;
}

function useRestoreSection(sectionId: string | undefined) {
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current || !sectionId) return;
    let cancelled = false;
    // Marked restored only once the scroll actually lands, not on scheduling:
    // StrictMode mounts, tears down, and remounts, and a flag set up front
    // would be spent on the run whose cleanup cancels the frame.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (cancelled) return;
        restored.current = true;
        // Never animated: this is where the reader already was, not a trip.
        document.getElementById(sectionId)?.scrollIntoView({ block: "start", behavior: "auto" });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [sectionId]);
}

function Workbench({
  mode,
  restoreSection,
  jumpTarget,
  onActiveSection,
  onImportCharacter,
  onResetAll,
  onDeleteCharacter,
  onSignOut,
  actionPending,
  onOpenPrint,
  textSize,
  onTextSizeChange,
  layout,
  onLayoutChange,
  onArrangementChange,
  ...props
}: BuilderProps & {
  mode: Mode;
  /** The section this page load's fragment named, scrolled back to once. */
  restoreSection: string | undefined;
  jumpTarget: JumpRequest | null;
  onActiveSection: (mode: Mode, sectionId: string) => void;
  onImportCharacter: (doc: CharacterDoc) => void;
  onResetAll: () => void;
  onDeleteCharacter: (id: string) => void;
  onSignOut: () => void;
  actionPending: boolean;
  onOpenPrint: () => void;
  textSize: TextSize;
  onTextSizeChange: (size: TextSize) => void;
  layout: LayoutChoices;
  onLayoutChange: (next: LayoutChoices) => void;
  onArrangementChange: (next: PlayArrangement) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  // The Play rail must rescan in the same render that mounts the phone-only panels.
  const narrow = useMediaQuery(NARROW_LAYOUT_QUERY);
  const [arranging, setArranging] = useState(false);
  // Leaving Play ends it: coming back mid-fight should show panels, not tiles.
  useEffect(() => {
    if (mode !== "play") setArranging(false);
  }, [mode]);
  const onArrangePlay = useCallback(() => {
    setArranging(true);
    requestJump({ mode: "play" });
  }, []);

  const onBuildSection = useCallback(
    (id: string) => onActiveSection("build", id),
    [onActiveSection],
  );
  const onPlaySection = useCallback((id: string) => onActiveSection("play", id), [onActiveSection]);
  const { update } = props;
  const onToggleDamageMode = useCallback(
    (weaponName: string) => update((d) => toggleDamageMode(d, weaponName)),
    [update],
  );
  const onPin = useCallback(
    (target: PinTarget, name: string) => update((d) => togglePin(d, target, name)),
    [update],
  );
  const onSettingsSection = useCallback(
    (id: string) => onActiveSection("settings", id),
    [onActiveSection],
  );

  return (
    <RollDataProvider doc={props.doc} sheet={props.sheet} refData={props.refData}>
      <LinkRefDataProvider refData={props.refData}>
        <SpellBonusesProvider doc={props.doc} sheet={props.sheet} refData={props.refData}>
          <div
            className={`layout layout--with-nav${mode === "play" ? " layout--play" : ""}${
              layout.sheetSide === "left" ? " layout--sheet-left" : ""
            }`}
          >
            {/* One boundary around the whole mode, rail included: SectionRestore
              is a sibling of the mode tree, so it waits on the same chunk the
              scroll target arrives in. */}
            <Suspense fallback={<ModeFallback />}>
              <SectionRestore sectionId={restoreSection} />
              <SectionJump request={jumpTarget} mode={mode} />
              {mode === "build" ? (
                <BuildMode {...props} onActiveSection={onBuildSection} />
              ) : mode === "settings" ? (
                <SettingsMode
                  {...props}
                  onActiveSection={onSettingsSection}
                  onImportCharacter={onImportCharacter}
                  onResetAll={onResetAll}
                  onDeleteCharacter={onDeleteCharacter}
                  onSignOut={onSignOut}
                  actionPending={actionPending}
                  onOpenPrint={onOpenPrint}
                  textSize={textSize}
                  onTextSizeChange={onTextSizeChange}
                  layout={layout}
                  onLayoutChange={onLayoutChange}
                  onArrangePlay={onArrangePlay}
                />
              ) : (
                <>
                  {/* Same header machinery as Build: StatStrip over the PlayNav
                    jump rail (see components/tracker/PlayNav). */}
                  <div className="mobile-build-header">
                    <StatStrip {...props} playing />
                    <PlayNav
                      {...props}
                      narrow={narrow}
                      arrangement={layout.arrangement}
                      arranging={arranging}
                      onActiveChange={onPlaySection}
                    />
                  </div>
                  <div className="build-col">
                    <Tracker
                      {...props}
                      narrow={narrow}
                      arrangement={layout.arrangement}
                      onArrangementChange={onArrangementChange}
                      arranging={arranging}
                      onArrangingChange={setArranging}
                    />
                  </div>
                </>
              )}
            </Suspense>
            <div className="sheet-col">
              <Sheet
                doc={props.doc}
                sheet={props.sheet}
                refData={props.refData}
                onToggleDamageMode={onToggleDamageMode}
                onPin={onPin}
              />
            </div>
          </div>
          <FloatingControls onOpenSheet={() => setSheetOpen(true)} />
          <ScrollTopButton />
          {sheetOpen && (
            <Dialog
              title={props.doc.identity.name || "Character Sheet"}
              onClose={() => setSheetOpen(false)}
            >
              {/* The picker dialogs fill `.dialog-body` with panes that scroll
                themselves; the sheet is one tall document, so it brings its
                own scroller or the dialog surface just clips it. */}
              <div className="sheet-dialog-scroll">
                <Sheet
                  doc={props.doc}
                  sheet={props.sheet}
                  refData={props.refData}
                  hideName
                  onToggleDamageMode={onToggleDamageMode}
                  onPin={onPin}
                />
              </div>
            </Dialog>
          )}
        </SpellBonusesProvider>
      </LinkRefDataProvider>
    </RollDataProvider>
  );
}
