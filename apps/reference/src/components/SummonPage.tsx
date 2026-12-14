/**
 * The `#/summon` helper: pick a summon spell and level, see the printed
 * creature list (plus the lower-level lists you're also allowed to draw
 * from), and open a creature with your feats and its template pre-applied.
 * No dice are ever rolled here -- counts render as the printed notation
 * ("1d3", "1d4+1") and the player rolls at the table.
 *
 * All interactive state (feats, caster level, template, selected creature,
 * evolutions) lives in the URL per useHashRoute's deep-link contract, so every
 * view is bookmarkable and shareable. The one exception is the feat toggles'
 * first load: with no query string at all (a fresh "#/summon/sm/3" link), they
 * seed from localStorage instead of defaulting to "no feats", since a
 * player's feats don't change spell to spell.
 *
 * Feats come in three shapes here. Statblock feats (Augment Summoning,
 * Moonlight/Starlight Summons) are `StatblockAdjustment`s the adjust module
 * applies. List feats (Summon Good/Neutral/Evil Monster) unlock an extra
 * creature table per level and carry a rider for creatures taken from it.
 * Note feats (Superior Summoning, Sacred Summons, Evolved Summoned Monster)
 * change how the spell is cast or what the creature can do in ways the
 * statblock can't honestly absorb, so they print as notes.
 */

import type { Monster } from "@pf1/schema";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { loadEntry, loadSummonSummaries } from "../data/loader.js";
import { recordSavedRecent } from "../hooks/useSaved.js";
import {
  detailHref,
  isPlainClick,
  navigateHash,
  printHref,
  summonHref,
  type Route,
  type SummonRouteParams,
} from "../hooks/useHashRoute.js";
import { usePrintReturn } from "../hooks/usePrintReturn.js";
import { focusListRow, useRevealCreature } from "../hooks/useSummonScroll.js";
import { useCasting, useTrackGroup } from "../hooks/useTrackState.js";
import {
  AUGMENT_SUMMONING_SLUG,
  EVOLVED_SLUG,
  summonWorksheet,
  VERSATILE_SM_SLUG,
  VERSATILE_SNA_SLUG,
} from "../model/adjust/summon.js";
import {
  MOONLIGHT_SUMMONS,
  STARLIGHT_SUMMONS,
  statblockTemplate,
} from "../model/adjust/templates.js";
import { EVOLUTIONS } from "../model/evolutions.js";
import {
  activeSummonAltLists,
  ALTERNATIVE_SUMMONING_OPTIONS_SLUG,
  romanLevel,
  SUMMON_ALT_LISTS,
  SUMMON_COUNTS,
  SUMMON_LISTS,
  SUMMON_SPELL_LABEL,
  type SummonAltList,
  type SummonListEntry,
  type SummonSpell,
} from "../model/summonLists.js";
import { loadStoredFeats, saveStoredFeats } from "../model/summonFeatMemory.js";
import {
  matchingRows,
  matchingVariants,
  summonEntryMatches,
  type SummonSummaryIndex,
} from "../model/summonFilters.js";
import { hasPrintReturn } from "../model/printReturn.js";
import { savedSummonRef } from "../model/savedStore.js";
import {
  collectionOriginState,
  readCollectionOrigin,
  type CollectionOrigin,
} from "../model/searchHistory.js";
import { CollectionBackLink } from "./CollectionBackLink.js";
import { originState, type SummonOrigin } from "../model/summonOrigin.js";
import {
  lowerTiersHolding,
  summonScrollAction,
  templateChoiceUnresolved,
} from "../model/summonView.js";
import type { RefIndex } from "../shared/indexCodec.js";
import {
  SUMMON_CAPABILITIES,
  SUMMON_CAPABILITY_LABEL,
  type SummonCapability,
  type SummonSummary,
} from "../shared/summonSummary.js";
import { AddToCollection } from "./AddToCollection.js";
import { AdjustmentPicker } from "./AdjustPanel.js";
import { MonsterView } from "./MonsterView.js";
import { SaveToggle } from "./SaveToggle.js";
import { PrintLink } from "./PrintLink.js";
import { CastingPanel } from "./CastingPanel.js";
import { ChangesPanel } from "./ChangesPanel.js";
import { TrackPanel } from "./TrackPanel.js";

/**
 * Superior Summoning (feat). Pathfinder RPG Ultimate Magic. Prerequisites:
 * Augment Summoning, caster level 3rd. "Benefit: Each time you cast a
 * summoning spell that conjures more than one creature, add one to the
 * total number of creatures summoned." Confirmed via aonprd.com FeatDisplay
 * for Superior Summoning. Represented as a count-rules note only, not a
 * StatblockAdjustment: the effect changes how many creatures you get, not
 * any one creature's statblock, and this app never rolls the dice for you.
 */
const SUPERIOR_SUMMONING_SLUG = "superior-summoning";

/**
 * Sacred Summons (feat). Ultimate Magic pg. 155. Prerequisites: aura class
 * feature, ability to cast summon monster. "When using summon monster to
 * summon creatures whose alignment subtype or subtypes exactly match your
 * aura, you may cast the spell as a standard action instead of with a
 * casting time of 1 round." A casting-time note; nothing on the statblock.
 */
const SACRED_SUMMONS_SLUG = "sacred-summons";

interface FeatOption {
  slug: string;
  label: string;
}

const FEAT_OPTIONS: Record<SummonSpell, readonly FeatOption[]> = {
  sm: [
    { slug: AUGMENT_SUMMONING_SLUG, label: "Augment Summoning" },
    { slug: SUPERIOR_SUMMONING_SLUG, label: "Superior Summoning" },
    { slug: SUMMON_ALT_LISTS.good.toggleSlug, label: SUMMON_ALT_LISTS.good.label },
    { slug: SUMMON_ALT_LISTS.neutral.toggleSlug, label: SUMMON_ALT_LISTS.neutral.label },
    { slug: SUMMON_ALT_LISTS.evil.toggleSlug, label: SUMMON_ALT_LISTS.evil.label },
    { slug: VERSATILE_SM_SLUG, label: "Versatile Summon Monster" },
    { slug: EVOLVED_SLUG, label: "Evolved Summoned Monster" },
    { slug: SACRED_SUMMONS_SLUG, label: "Sacred Summons" },
  ],
  sna: [
    { slug: AUGMENT_SUMMONING_SLUG, label: "Augment Summoning" },
    { slug: SUPERIOR_SUMMONING_SLUG, label: "Superior Summoning" },
    { slug: MOONLIGHT_SUMMONS.key, label: MOONLIGHT_SUMMONS.label },
    { slug: STARLIGHT_SUMMONS.key, label: STARLIGHT_SUMMONS.label },
    { slug: VERSATILE_SNA_SLUG, label: "Versatile Summon Nature's Ally" },
  ],
};

export function SummonPage({
  index,
  route,
  origin,
  collectionOrigin,
}: {
  index: RefIndex;
  route: Extract<Route, { kind: "summon" }>;
  /** The spell page the reader opened the helper from; null for a fresh deep link. */
  origin: SummonOrigin | null;
  collectionOrigin: CollectionOrigin | null;
}) {
  useOriginPreservingLinks(origin, collectionOrigin !== null);
  if (!route.spell) return <SummonLanding />;
  if (!route.level) return <SummonSpellLanding spell={route.spell} origin={origin} />;
  return (
    <SummonLevelPage
      // A different spell or level starts a fresh page: no carried-over row marks or open tiers.
      key={`${route.spell}-${route.level}`}
      index={index}
      spell={route.spell}
      level={route.level}
      params={route.params}
      origin={origin}
      collectionOrigin={collectionOrigin}
    />
  );
}

/** Back to the spell page the helper was opened from; a fresh deep link backs out to the summon landing. */
function SummonBackLink({ origin }: { origin: SummonOrigin | null }) {
  return (
    <a className="back-link" href={origin?.href ?? "#/summon"}>
      ← {origin?.name ?? "Summons"}
    </a>
  );
}

/**
 * Every link inside the helper is a plain anchor, which would push an entry
 * with no state and drop the spell back link, so stamp the origin onto any
 * link that stays inside the helper. A modified click still opens a fresh tab.
 */
function useOriginPreservingLinks(origin: SummonOrigin | null, fromCollection: boolean): void {
  const href = origin?.href;
  const name = origin?.name;
  useEffect(() => {
    if ((!href || !name) && !fromCollection) return;
    const onClick = (event: MouseEvent) => {
      if (!isPlainClick(event)) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      const target = link?.getAttribute("href");
      if (
        !target?.startsWith("#/summon") ||
        !link?.closest(".summon-page") ||
        event.defaultPrevented
      )
        return;
      const collectionOrigin = readCollectionOrigin(window.history.state);
      event.preventDefault();
      navigateHash(
        target,
        collectionOrigin
          ? collectionOriginState(collectionOrigin)
          : href && name
            ? originState({ href, name })
            : null,
      );
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [href, name, fromCollection]);
}

function SummonLanding() {
  return (
    <div className="summon-page">
      <p className="summon-intro">
        Pick a summoning spell and level. Statblocks come pre-adjusted for templates and your feats.
      </p>
      {(["sm", "sna"] as const).map((spell) => (
        <SpellLevelPicker key={spell} spell={spell} />
      ))}
    </div>
  );
}

function SummonSpellLanding({
  spell,
  origin,
}: {
  spell: SummonSpell;
  origin: SummonOrigin | null;
}) {
  return (
    <div className="summon-page">
      <SummonBackLink origin={origin} />
      <SpellLevelPicker spell={spell} />
    </div>
  );
}

function SpellLevelPicker({ spell }: { spell: SummonSpell }) {
  const levels = Array.from({ length: 9 }, (_, i) => i + 1);
  return (
    <section className="summon-spell-block">
      <h2 className="summon-spell-title">{SUMMON_SPELL_LABEL[spell]}</h2>
      <div className="summon-level-links">
        {levels.map((level) => (
          <a key={level} className="summon-level-link" href={summonHref(spell, level)}>
            {romanLevel(level)}
          </a>
        ))}
      </div>
    </section>
  );
}

/** Not a feat: a campaign-level switch for the Adventure Path alternative lists, kept in the same URL slot. */
const LIST_OPTIONS: readonly FeatOption[] = [
  { slug: ALTERNATIVE_SUMMONING_OPTIONS_SLUG, label: "Alternative Summoning Options" },
];

function SummonLevelPage({
  index,
  spell,
  level,
  params,
  origin,
  collectionOrigin,
}: {
  index: RefIndex;
  spell: SummonSpell;
  level: number;
  params: SummonRouteParams;
  origin: SummonOrigin | null;
  collectionOrigin: CollectionOrigin | null;
}) {
  usePrintReturn(!params.creature, window.location.hash);
  // No query string at all means a fresh link -- seed feats from localStorage
  // rather than the URL. Any query at all (even just ?cl=5) means the URL is
  // already the source of truth for feats too.
  const hasQuery = window.location.hash.includes("?");
  const feats = useMemo(
    () => (hasQuery ? params.feats : loadStoredFeats()),
    [hasQuery, params.feats],
  );
  const featSet = useMemo(() => new Set(feats), [feats]);
  const superiorOn = featSet.has(SUPERIOR_SUMMONING_SLUG);
  const altLists = useMemo(() => activeSummonAltLists(spell, featSet), [spell, featSet]);

  // One request for the whole helper. A failure leaves the rows without
  // summaries and hides the capability controls: missing data never reads as
  // a confirmed absence.
  const [summaries, setSummaries] = useState<SummonSummaryIndex | null>(null);
  useEffect(() => {
    let live = true;
    loadSummonSummaries().then(
      (loaded) => {
        if (live) setSummaries(loaded);
      },
      () => {
        if (live) setSummaries(null);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const [capabilities, setCapabilities] = useState<ReadonlySet<SummonCapability>>(() => new Set());
  const activeCapabilities = useMemo(
    () => SUMMON_CAPABILITIES.filter((capability) => capabilities.has(capability)),
    [capabilities],
  );

  const creature = params.creature;
  // A creature already in the URL on arrival (shared link, saved entry) is
  // brought into view too, unless a print return is about to restore the scroll.
  const [reveal, setReveal] = useState(
    () =>
      summonScrollAction(null, creature) === "reveal-creature" &&
      !hasPrintReturn(window.location.hash),
  );
  const [previous, setPrevious] = useState<string | undefined>();
  const [openTiers, setOpenTiers] = useState<ReadonlySet<number>>(
    () => new Set(creature ? lowerTiersHolding(spell, level, creature, altLists) : []),
  );
  const shown = useRef(creature);
  useLayoutEffect(() => {
    const prev = shown.current;
    if (prev === creature) return;
    shown.current = creature;
    const action = summonScrollAction(prev, creature);
    if (action === "reveal-creature" && creature) {
      setReveal(true);
      setPrevious(undefined);
      const tiers = lowerTiersHolding(spell, level, creature, altLists);
      setOpenTiers((open) =>
        tiers.every((t) => open.has(t)) ? open : new Set([...open, ...tiers]),
      );
    } else if (action === "restore-list" && prev) {
      setReveal(false);
      setPrevious(prev);
      focusListRow(prev);
    }
  }, [creature, spell, level, altLists]);

  function navigate(patch: Partial<SummonRouteParams>): void {
    navigateHash(
      summonHref(spell, level, {
        feats,
        template: params.template,
        creature: params.creature,
        cl: params.cl,
        evo: params.evo,
        ...patch,
      }),
      collectionOrigin
        ? collectionOriginState(collectionOrigin)
        : origin
          ? originState(origin)
          : null,
    );
  }

  function toggleFeat(slug: string): void {
    const next = featSet.has(slug) ? feats.filter((f) => f !== slug) : [...feats, slug];
    saveStoredFeats(next);
    navigate({ feats: next });
  }

  function toggleCapability(capability: SummonCapability): void {
    setCapabilities((previous) => {
      const next = new Set(previous);
      if (next.has(capability)) next.delete(capability);
      else next.add(capability);
      return next;
    });
  }

  function hrefFor(creatureId: string): string {
    return summonHref(spell, level, {
      feats,
      template: params.template,
      cl: params.cl,
      evo: params.evo,
      creature: creatureId,
    });
  }

  const entries = SUMMON_LISTS[spell][level] ?? [];
  const lowerLevels = Array.from({ length: level - 1 }, (_, i) => level - 1 - i);
  const listsForLevel = (lvl: number) => [
    SUMMON_LISTS[spell][lvl] ?? [],
    ...altLists.map((key) => SUMMON_ALT_LISTS[key].levels[lvl] ?? []),
  ];
  const filtering = summaries !== null && activeCapabilities.length > 0;
  const currentShown = filtering
    ? listsForLevel(level).reduce(
        (count, list) => count + matchingRows(list, summaries, activeCapabilities),
        0,
      )
    : 0;
  const lowerShown = filtering
    ? lowerLevels
        .flatMap(listsForLevel)
        .reduce((count, list) => count + matchingRows(list, summaries, activeCapabilities), 0)
    : 0;
  const rounds = params.cl ? `${params.cl} ${params.cl === 1 ? "round" : "rounds"}` : undefined;
  const durationLine = rounds ? `Duration: ${rounds}` : "1 round per caster level";
  const creatureLabel = useMemo(
    () =>
      params.creature &&
      (index.entries.find(
        (entry) => entry.collection === "monsters" && entry.id === params.creature,
      )?.name ??
        "Unavailable creature"),
    [index, params.creature],
  );
  const templateLabel = params.template ? statblockTemplate(params.template)?.label : undefined;
  const saveLabel =
    `${SUMMON_SPELL_LABEL[spell]} ${romanLevel(level)}` +
    (creatureLabel ? `: ${creatureLabel}` : "") +
    (templateLabel ? ` (${templateLabel})` : "");
  const saveRef = savedSummonRef(
    spell,
    level,
    {
      feats,
      template: params.template,
      creature: params.creature,
      cl: params.cl,
      evo: params.evo,
    },
    saveLabel,
  );

  const setup = (
    <SummonSetup
      spell={spell}
      featSet={featSet}
      cl={params.cl}
      durationLine={durationLine}
      onToggleFeat={toggleFeat}
      onSetCl={(cl) => navigate({ cl })}
    />
  );
  const setupActive = [...FEAT_OPTIONS[spell], ...LIST_OPTIONS]
    .filter((opt) => featSet.has(opt.slug))
    .map((opt) => opt.label);
  const setupSummary = [
    setupActive.length > 0 ? setupActive.join(", ") : "no feats",
    rounds ? `CL ${params.cl} (${rounds})` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="summon-page">
      {collectionOrigin ? (
        <CollectionBackLink origin={collectionOrigin} />
      ) : (
        <SummonBackLink origin={origin} />
      )}
      <div className="summon-head">
        <h2 className="summon-spell-title">
          {SUMMON_SPELL_LABEL[spell]} {romanLevel(level)}
        </h2>
        <div className="detail-actions">
          <SaveToggle savedRef={saveRef} name={saveLabel} />
          <AddToCollection savedRef={saveRef} name={saveLabel} />
          {!params.creature && (
            <PrintLink
              href={printHref({ kind: "summon", spell, level, feats, cl: params.cl, evo: [] })}
            />
          )}
        </div>
      </div>

      {!creature && setup}

      <p className="summon-count-rules">
        This level: {SUMMON_COUNTS.sameLevel}. One level lower: {SUMMON_COUNTS.oneLower} of the same
        kind. Two or more levels lower: {SUMMON_COUNTS.twoOrMoreLower} of the same kind.
        {superiorOn && (
          <span className="summon-superior-note">
            {" "}
            Superior Summoning: +1 creature whenever you summon more than one.
          </span>
        )}
      </p>

      {featSet.has(SACRED_SUMMONS_SLUG) && spell === "sm" && (
        <p className="summon-cast-note">
          Sacred Summons: a creature whose alignment subtypes exactly match your aura is cast as a
          standard action instead of 1 round.
        </p>
      )}
      {altLists.includes("evil") && (
        <p className="summon-cast-note">
          Summon Evil Monster: a creature from that list is cast as a standard action. It appears as
          normal but cannot act until your next turn; it is not flat-footed and may make attacks of
          opportunity.
        </p>
      )}

      {summaries && (
        <SummonCapabilityFilter
          active={capabilities}
          onToggle={toggleCapability}
          onClear={() => setCapabilities(new Set())}
        />
      )}

      {filtering && currentShown === 0 && (
        <p className="summon-no-hits" role="status">
          {lowerShown > 0
            ? "No creature on this level's lists has all of those. Some are on the lower-level lists below."
            : "No creature on these lists has all of those. Clear the filters to see every option."}
        </p>
      )}

      <SummonLevelLists
        level={level}
        entries={entries}
        altLists={altLists}
        hrefFor={hrefFor}
        selectedId={creature}
        previousId={previous}
        summaries={summaries}
        activeCapabilities={activeCapabilities}
      />

      {lowerLevels.map((lvl) => {
        const tierShown = filtering
          ? listsForLevel(lvl).reduce(
              (count, list) => count + matchingRows(list, summaries, activeCapabilities),
              0,
            )
          : 0;
        if (filtering && tierShown === 0) return null;
        const stepsDown = level - lvl;
        const countLabel =
          stepsDown === 1
            ? `${SUMMON_COUNTS.oneLower} of the same kind`
            : `${SUMMON_COUNTS.twoOrMoreLower} of the same kind`;
        return (
          <details
            key={lvl}
            className="summon-lower-level"
            open={openTiers.has(lvl)}
            onToggle={(e) => {
              const isOpen = e.currentTarget.open;
              setOpenTiers((open) => {
                if (open.has(lvl) === isOpen) return open;
                const next = new Set(open);
                if (isOpen) next.add(lvl);
                else next.delete(lvl);
                return next;
              });
            }}
          >
            <summary>
              {SUMMON_SPELL_LABEL[spell]} {romanLevel(lvl)} list ({countLabel})
            </summary>
            <SummonLevelLists
              level={lvl}
              entries={SUMMON_LISTS[spell][lvl] ?? []}
              altLists={altLists}
              hrefFor={hrefFor}
              selectedId={creature}
              previousId={previous}
              summaries={summaries}
              activeCapabilities={activeCapabilities}
            />
          </details>
        );
      })}

      {creature && (
        <SummonCreaturePanel
          // Keyed so per-creature tracker state resets when the selection changes.
          key={creature}
          index={index}
          spell={spell}
          uptoLevel={level}
          creatureId={creature}
          label={creatureLabel || creature}
          templateKey={params.template}
          featSet={featSet}
          altLists={altLists}
          evo={params.evo}
          cl={params.cl}
          reveal={reveal}
          changeHref={summonHref(spell, level, {
            feats,
            template: params.template,
            cl: params.cl,
            evo: params.evo,
          })}
          setup={setup}
          setupSummary={setupSummary}
          onSetTemplate={(key) => navigate({ template: key })}
          onSetEvo={(slugs) => navigate({ evo: slugs })}
        />
      )}
    </div>
  );
}

/** Feat toggles, the alternative-list switch and caster level: everything that shapes the lists and the result but is not a creature. */
function SummonSetup({
  spell,
  featSet,
  cl,
  durationLine,
  onToggleFeat,
  onSetCl,
}: {
  spell: SummonSpell;
  featSet: ReadonlySet<string>;
  cl: number | undefined;
  durationLine: string;
  onToggleFeat: (slug: string) => void;
  onSetCl: (cl: number | undefined) => void;
}) {
  const group = (label: string, options: readonly FeatOption[]) => (
    <div className="summon-feats adjust-picker-grid" role="group" aria-label={label}>
      {options.map((opt) => {
        const on = featSet.has(opt.slug);
        return (
          <label key={opt.slug} className={on ? "adjust-option is-on" : "adjust-option"}>
            <input type="checkbox" checked={on} onChange={() => onToggleFeat(opt.slug)} />
            <span className="adjust-option-box" aria-hidden="true" />
            <span className="adjust-option-label">{opt.label}</span>
          </label>
        );
      })}
    </div>
  );
  return (
    <>
      {group("Feats", FEAT_OPTIONS[spell])}
      {group("Lists", LIST_OPTIONS)}

      <label className="cl-input">
        CL
        <input
          type="number"
          min={1}
          max={40}
          value={cl ?? ""}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              onSetCl(undefined);
              return;
            }
            const n = Number.parseInt(raw, 10);
            onSetCl(Number.isFinite(n) ? Math.max(1, Math.min(40, n)) : undefined);
          }}
        />
        <span className="cl-hint">caster level (optional), sets the duration below</span>
      </label>

      <p className="summon-duration">{durationLine}</p>
    </>
  );
}

/**
 * A folded editor with its current choices on the summary line. Open state is
 * the reader's: edits inside never close it, and re-renders never reset it.
 */
function Disclosure({
  className,
  initiallyOpen,
  summary,
  children,
}: {
  className: string;
  initiallyOpen: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <details
      className={`summon-disclosure ${className}`}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

/**
 * Capability chips above the lists. A chip is a toggle; the active row names
 * every chosen capability and carries the one clear action.
 */
function SummonCapabilityFilter({
  active,
  onToggle,
  onClear,
}: {
  active: ReadonlySet<SummonCapability>;
  onToggle: (capability: SummonCapability) => void;
  onClear: () => void;
}) {
  const activeLabels = SUMMON_CAPABILITIES.filter((capability) => active.has(capability)).map(
    (capability) => SUMMON_CAPABILITY_LABEL[capability],
  );
  return (
    <div className="summon-filters">
      <p className="summon-filter-label">Filter by capability</p>
      <div className="chip-row summon-capabilities" role="group" aria-label="Filter by capability">
        {SUMMON_CAPABILITIES.map((capability) => (
          <button
            key={capability}
            type="button"
            className="chip"
            aria-pressed={active.has(capability)}
            onClick={() => onToggle(capability)}
          >
            {SUMMON_CAPABILITY_LABEL[capability]}
          </button>
        ))}
      </div>
      {activeLabels.length > 0 && (
        <div className="filters-active summon-filters-active">
          <span className="filters-summary">{activeLabels.join(" · ")}</span>
          <button
            type="button"
            className="chip filters-clear"
            aria-label="Clear capability filters"
            onClick={onClear}
          >
            Clear
          </button>
        </div>
      )}
      <p className="summon-stat-basis">Base values, before templates and feats.</p>
    </div>
  );
}

/** One level's standard rows, followed by each unlocked alignment list's rows for that level. */
function SummonLevelLists({
  level,
  entries,
  altLists,
  hrefFor,
  selectedId,
  previousId,
  summaries,
  activeCapabilities,
}: {
  level: number;
  entries: readonly SummonListEntry[];
  altLists: readonly SummonAltList[];
  hrefFor: (id: string) => string;
  selectedId: string | undefined;
  previousId: string | undefined;
  summaries: SummonSummaryIndex | null;
  activeCapabilities: readonly SummonCapability[];
}) {
  return (
    <>
      <SummonEntryList
        entries={entries}
        hrefFor={hrefFor}
        selectedId={selectedId}
        previousId={previousId}
        summaries={summaries}
        activeCapabilities={activeCapabilities}
      />
      {altLists.map((key) => {
        const def = SUMMON_ALT_LISTS[key];
        const rows = def.levels[level] ?? [];
        if (
          summaries !== null &&
          activeCapabilities.length > 0 &&
          matchingRows(rows, summaries, activeCapabilities) === 0
        ) {
          return null;
        }
        return (
          <section key={key} className="summon-alt-section">
            <h4 className="summon-alt-heading">
              {def.label} {romanLevel(level)}
              <span className="summon-alt-source">{def.source}</span>
            </h4>
            <SummonEntryList
              entries={rows}
              hrefFor={hrefFor}
              selectedId={selectedId}
              previousId={previousId}
              summaries={summaries}
              activeCapabilities={activeCapabilities}
            />
          </section>
        );
      })}
    </>
  );
}

function SummonEntryList({
  entries,
  hrefFor,
  selectedId,
  previousId,
  summaries,
  activeCapabilities,
}: {
  entries: readonly SummonListEntry[];
  hrefFor: (id: string) => string;
  selectedId: string | undefined;
  previousId: string | undefined;
  summaries: SummonSummaryIndex | null;
  activeCapabilities: readonly SummonCapability[];
}) {
  // The open creature and the one just closed stay listed under any filter, so
  // Change creature can return focus to its row.
  const pinned = (entry: SummonListEntry) =>
    [entry.monsterId, ...(entry.variants ?? []).map((v) => v.monsterId)].some(
      (id) => id !== null && (id === selectedId || id === previousId),
    );
  const visible =
    summaries !== null && activeCapabilities.length > 0
      ? entries.filter(
          (entry) => pinned(entry) || summonEntryMatches(entry, summaries, activeCapabilities),
        )
      : entries;
  if (visible.length === 0) return null;
  return (
    <ul className="summon-entry-list">
      {visible.map((entry, i) => (
        <li key={`${entry.label}-${i}`}>
          <SummonEntryRow
            entry={entry}
            hrefFor={hrefFor}
            selectedId={selectedId}
            previousId={previousId}
            summaries={summaries}
            activeCapabilities={activeCapabilities}
          />
        </li>
      ))}
    </ul>
  );
}

/** `is-selected` for the open creature, `is-previous` for the one just closed with Change creature. */
function rowMark(id: string, selectedId: string | undefined, previousId: string | undefined) {
  if (selectedId === id) return " is-selected";
  return previousId === id ? " is-previous" : "";
}

/**
 * HP, AC, movement, senses and a few abilities, in one scannable line. A row
 * printed with a template shows the base creature's numbers, and says so.
 */
function SummonEntryStats({
  summary,
  templated = false,
}: {
  summary: SummonSummary | undefined;
  templated?: boolean;
}) {
  if (!summary) return null;
  const parts: string[] = templated ? ["base"] : [];
  if (summary.hp !== undefined) parts.push(`HP ${summary.hp}`);
  if (summary.ac !== undefined) parts.push(`AC ${summary.ac}`);
  if (summary.speed) parts.push(summary.speed);
  parts.push(...summary.senses, ...summary.abilities);
  if (parts.length === (templated ? 1 : 0)) return null;
  return <span className="summon-entry-stats">{parts.join(" · ")}</span>;
}

function SummonEntryRow({
  entry,
  hrefFor,
  selectedId,
  previousId,
  summaries,
  activeCapabilities,
}: {
  entry: SummonListEntry;
  hrefFor: (id: string) => string;
  selectedId: string | undefined;
  previousId: string | undefined;
  summaries: SummonSummaryIndex | null;
  activeCapabilities: readonly SummonCapability[];
}) {
  if (entry.variants && entry.variants.length > 0) {
    const matching = summaries
      ? matchingVariants(entry, summaries, activeCapabilities)
      : entry.variants;
    const variants = entry.variants.filter(
      (v) => v.monsterId === selectedId || v.monsterId === previousId || matching.includes(v),
    );
    return (
      <div className="summon-entry-body">
        <span className="summon-entry-label">{entry.label}</span>
        {entry.note && <span className="summon-entry-note">{entry.note}</span>}
        <span className="summon-variant-list">
          {variants.map((v) => (
            <a
              key={v.monsterId}
              className={`summon-variant-link${rowMark(v.monsterId, selectedId, previousId)}`}
              href={hrefFor(v.monsterId)}
              data-creature={v.monsterId}
              aria-current={selectedId === v.monsterId ? "true" : undefined}
            >
              <span className="summon-entry-label">{v.label}</span>
              <SummonEntryStats summary={summaries?.[v.monsterId]} />
            </a>
          ))}
        </span>
      </div>
    );
  }

  if (entry.monsterId) {
    const id = entry.monsterId;
    return (
      <a
        className={`summon-entry-link${rowMark(id, selectedId, previousId)}`}
        href={hrefFor(id)}
        data-creature={id}
        aria-current={selectedId === id ? "true" : undefined}
      >
        <span className="summon-entry-label">{entry.label}</span>
        {entry.note && <span className="summon-entry-note">{entry.note}</span>}
        <SummonEntryStats
          summary={summaries?.[id]}
          templated={entry.templated === true || entry.template !== undefined}
        />
      </a>
    );
  }

  // A printed row with no statblock behind it (the bestiary data lacks the
  // creature): the label stays, with its note, as an inert line rather than a
  // dead click target or a stand-in creature.
  return (
    <span className="summon-entry-body summon-entry-inert">
      <span className="summon-entry-label">{entry.label}</span>
      {entry.note && <span className="summon-entry-note">{entry.note}</span>}
    </span>
  );
}

type CreatureState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; monster: Monster };

function SummonCreaturePanel({
  index,
  spell,
  uptoLevel,
  creatureId,
  label,
  templateKey,
  featSet,
  altLists,
  evo,
  cl,
  reveal,
  changeHref,
  setup,
  setupSummary,
  onSetTemplate,
  onSetEvo,
}: {
  index: RefIndex;
  spell: SummonSpell;
  uptoLevel: number;
  creatureId: string;
  /** The index's name for the creature, shown until its statblock loads. */
  label: string;
  templateKey: string | undefined;
  featSet: ReadonlySet<string>;
  altLists: readonly SummonAltList[];
  evo: readonly string[];
  cl: number | undefined;
  /** Bring this panel into view and focus it once it loads. */
  reveal: boolean;
  /** The same spell, level and setup with no creature chosen. */
  changeHref: string;
  setup: ReactNode;
  setupSummary: string;
  onSetTemplate: (key: string | undefined) => void;
  onSetEvo: (slugs: string[]) => void;
}) {
  const [state, setState] = useState<CreatureState>({ status: "loading" });
  const recorded = useRef(false);
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const group = useTrackGroup(creatureId);
  const [casting, setCasting] = useCasting(creatureId);
  const track = group.states[group.activeIndex] ?? group.states[0]!;

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    loadEntry(index, "monsters", creatureId).then(
      (monster) => {
        if (!live) return;
        setState(monster ? { status: "ready", monster } : { status: "missing" });
      },
      (err: unknown) => {
        if (!live) return;
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      live = false;
    };
  }, [index, creatureId]);
  usePrintReturn(state.status === "ready", window.location.hash);
  useRevealCreature(reveal, state.status, panelRef, headingRef);

  // A summon recent is a creature that actually opened, with the configuration
  // that opened it. Toggling a template or feat on the same creature is not a
  // new lookup, so it records once per panel.
  useEffect(() => {
    if (state.status !== "ready" || recorded.current) return;
    recorded.current = true;
    recordSavedRecent(
      savedSummonRef(
        spell,
        uptoLevel,
        {
          feats: [...featSet],
          template: templateKey,
          creature: creatureId,
          cl,
          evo: [...evo],
        },
        `${SUMMON_SPELL_LABEL[spell]} ${romanLevel(uptoLevel)}: ${state.monster.name}`,
      ),
    );
  }, [state, spell, uptoLevel, creatureId, templateKey, cl, featSet, evo]);
  const neutralOn = altLists.includes("neutral");
  const versatileSmOn = spell === "sm" && featSet.has(VERSATILE_SM_SLUG);
  const versatileSnaOn = spell === "sna" && featSet.has(VERSATILE_SNA_SLUG);
  const evolvedOn = spell === "sm" && featSet.has(EVOLVED_SLUG);

  const worksheet = useMemo(
    () =>
      state.status === "ready"
        ? summonWorksheet({
            spell,
            uptoLevel,
            creatureId,
            monster: state.monster,
            feats: featSet,
            altLists,
            templateKey,
            evo,
            conditions: track.conditions,
          })
        : null,
    [state, spell, uptoLevel, creatureId, featSet, altLists, templateKey, evo, track.conditions],
  );

  const entry = worksheet?.found?.entry;
  const found = worksheet?.found;
  const forcedTemplate = worksheet?.forcedTemplate;
  const templateOptions = worksheet?.templateOptions ?? [];
  const disabledTemplates = worksheet?.disabledTemplates;
  const pickedTemplate = worksheet?.pickedTemplate;
  const templateUnresolved = templateChoiceUnresolved({
    templated: entry?.templated === true,
    forced: forcedTemplate !== undefined,
    picked: pickedTemplate !== undefined,
    optionCount: templateOptions.length,
  });

  return (
    <section ref={panelRef} className="summon-creature-panel">
      <div className="summon-creature-head">
        <h3 ref={headingRef} tabIndex={-1} className="summon-creature-title">
          {state.status === "ready" ? state.monster.name : label}
          {entry?.note && <span className="summon-entry-note"> · {entry.note}</span>}
        </h3>
        <a className="btn-ghost summon-change" href={changeHref}>
          Change creature
        </a>
      </div>

      {state.status === "loading" && <p className="notice">Loading…</p>}
      {state.status === "missing" && (
        <p className="notice is-error">
          No monster with id <code>{creatureId}</code>.
        </p>
      )}
      {state.status === "error" && (
        <p className="notice is-error">Could not load that creature: {state.message}</p>
      )}

      {worksheet && (
        <>
          <a className="summon-open-link" href={detailHref("monsters", creatureId)}>
            Open in the bestiary
          </a>
          <PrintLink
            href={printHref({
              kind: "summon",
              spell,
              level: uptoLevel,
              creature: creatureId,
              feats: [...featSet],
              template: templateKey,
              cl,
              evo,
            })}
          />
        </>
      )}

      <Disclosure
        className="summon-setup"
        initiallyOpen={false}
        summary={
          <>
            <span className="summon-disclosure-label">Feats and caster level</span>
            <span className="summon-disclosure-active">{setupSummary}</span>
            <span className="summon-disclosure-edit">edit</span>
          </>
        }
      >
        {setup}
      </Disclosure>

      {worksheet && (
        <>
          {forcedTemplate && found && found.list !== "standard" && (
            <p className="summon-template-footnote">
              Printed on the {SUMMON_ALT_LISTS[found.list].label} list as a{" "}
              {forcedTemplate.label.toLowerCase()}; the template is applied.
            </p>
          )}

          {templateOptions.length > 0 && (
            <Disclosure
              className={templateUnresolved ? "summon-template is-unresolved" : "summon-template"}
              initiallyOpen={templateUnresolved}
              summary={
                <>
                  <span className="summon-disclosure-label">Template</span>
                  <span className="summon-disclosure-active">
                    {pickedTemplate
                      ? pickedTemplate.label
                      : templateUnresolved
                        ? "choose one"
                        : "none"}
                  </span>
                  {disabledTemplates && disabledTemplates.size > 0 && (
                    <span className="summon-disclosure-aside">
                      {disabledTemplates.size} not available for this creature
                    </span>
                  )}
                  <span className="summon-disclosure-edit">edit</span>
                </>
              }
            >
              <AdjustmentPicker
                options={templateOptions}
                selected={pickedTemplate ? new Set([pickedTemplate.key]) : new Set()}
                onToggle={(key) => onSetTemplate(templateKey === key ? undefined : key)}
                disabled={disabledTemplates}
              />
              {entry?.templated && (
                <p className="summon-template-footnote">
                  Core Rulebook table footnote: summoned with the celestial template if you are
                  good, or the fiendish template if you are evil. If you are neutral, you may choose
                  either.
                  {found?.list.startsWith("ap-") &&
                    " The Adventure Path compilation reads the asterisk as celestial if good, entropic if chaotic, fiendish if evil, resolute if lawful."}
                  {neutralOn &&
                    " Summon Neutral Monster: counterpoised may stand in for either, with +2 on Will."}
                  {versatileSmOn &&
                    " Versatile Summon Monster: an aerial, aqueous, chthonic, dark, fiery, or primordial creature instead (you chose two of these when you took the feat)."}
                </p>
              )}
              {versatileSnaOn && (
                <p className="summon-template-footnote">
                  Versatile Summon Nature's Ally: an animal, humanoid, or vermin can take one of
                  these templates instead of the Augment Summoning benefit. Several creatures from
                  one casting all take the same template.
                </p>
              )}
            </Disclosure>
          )}

          {evolvedOn && (
            <Disclosure
              className="summon-evolution"
              initiallyOpen={evo.length === 0}
              summary={
                <>
                  <span className="summon-disclosure-label">Evolution</span>
                  <span className="summon-disclosure-active">
                    {evo.length > 0
                      ? evo
                          .map((slug) => EVOLUTIONS.find((e) => e.slug === slug)?.name ?? slug)
                          .join(", ")
                      : "choose one per feat"}
                  </span>
                  <span className="summon-disclosure-edit">edit</span>
                </>
              }
            >
              <EvolutionPicker
                selected={evo}
                attacksAllowed={worksheet.attacksAllowed}
                onToggle={(slug) =>
                  onSetEvo(evo.includes(slug) ? evo.filter((s) => s !== slug) : [...evo, slug])
                }
              />
            </Disclosure>
          )}

          <CastingPanel casting={casting} onChange={setCasting} cl={cl} group={group} />

          <TrackPanel monster={worksheet.result.monster} group={group} />

          <MonsterView
            monster={worksheet.result.monster}
            appliedLabels={worksheet.appliedLabels}
            notes={[...worksheet.result.notes, ...worksheet.notes]}
            comparison={
              state.status === "ready" && (
                <ChangesPanel
                  base={state.monster}
                  adjustments={worksheet.adjustments}
                  result={worksheet.result}
                  extraNotes={worksheet.notes}
                  copy={group.states.length > 1 ? group.activeIndex + 1 : undefined}
                />
              )
            }
          />
        </>
      )}
    </section>
  );
}

/** Evolved Summoned Monster's 1-point evolution picks, one tick per feat taken. */
function EvolutionPicker({
  selected,
  attacksAllowed,
  onToggle,
}: {
  selected: readonly string[];
  attacksAllowed: boolean;
  onToggle: (slug: string) => void;
}) {
  return (
    <div className="adjust-picker">
      <div className="adjust-picker-head">
        <span className="adjust-picker-title">Evolution</span>
        <span className="adjust-picker-hint">one per Evolved Summoned Monster feat you have</span>
      </div>
      <div className="adjust-picker-grid">
        {EVOLUTIONS.map((evolution) => {
          const on = selected.includes(evolution.slug);
          const blocked = evolution.attack === true && !attacksAllowed;
          const classes = ["adjust-option"];
          if (on) classes.push("is-on");
          if (blocked) classes.push("is-disabled");
          return (
            <label
              key={evolution.slug}
              className={classes.join(" ")}
              title={
                blocked
                  ? `${evolution.name}: attack evolutions need a Medium or larger creature.`
                  : evolution.text
              }
            >
              <input
                type="checkbox"
                checked={on}
                disabled={blocked && !on}
                onChange={() => onToggle(evolution.slug)}
              />
              <span className="adjust-option-box" aria-hidden="true" />
              <span className="adjust-option-label">{evolution.name}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
