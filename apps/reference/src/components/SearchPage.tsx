import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { detailHref, navigateHash } from "../hooks/useHashRoute.js";
import { useSearchRestore } from "../hooks/useSearchRestore.js";
import type { SearchState } from "../hooks/useSearchState.js";
import {
  countByCollection,
  explainEmptyResults,
  featTypeCounts,
  optionKindCounts,
  RESULT_PAGE,
  searchIndex,
  type EmptySearch,
  type SearchFilter,
} from "../model/search.js";
import { readSnapshot, rowKey } from "../model/searchHistory.js";
import { reconcileFilter, searchHref } from "../model/searchUrl.js";
import {
  keepFacets,
  spellBasis,
  spellClassChoices,
  spellLevelChoices,
  spellRowLevels,
  EMPTY_FACETS,
  type SpellFacets,
} from "../model/searchFacets.js";
import {
  COLLECTION_BADGE,
  COLLECTION_LABEL,
  COLLECTIONS,
  type CollectionId,
} from "../shared/collections.js";
import {
  ARMOR_PROFICIENCIES,
  ARMOR_PROFICIENCY_LABEL,
  ARMOR_SLOTS,
  ARMOR_SLOT_LABEL,
  ITEM_MAGIC_LABEL,
  ITEM_MAGIC_VALUES,
  ITEM_SLOT_LABEL,
  itemActive,
  itemSlotCounts,
  knownArmorProficiency,
  knownArmorSlot,
  knownItemMagic,
  knownItemSlot,
  knownWeaponCategory,
  knownWeaponProficiency,
  PRICE_BOUNDS,
  priceBoundLabel,
  type ArmorFacets,
  type ItemFacets,
  type WeaponFacets,
  weaponActive,
  WEAPON_CATEGORIES,
  WEAPON_CATEGORY_LABEL,
  WEAPON_PROFICIENCIES,
  WEAPON_PROFICIENCY_LABEL,
  armorActive,
} from "../shared/gearFacets.js";
import type { IndexEntry, RefIndex } from "../shared/indexCodec.js";
import {
  creatureTypeLabel,
  CR_CHOICES,
  CREATURE_TYPES,
  ENVIRONMENT_LABELS,
  ENVIRONMENT_TERMS,
  knownCreatureType,
  knownSize,
  MONSTER_SIZES,
  monsterActive,
  monsterEnvironmentTerms,
  type MonsterFacets,
} from "../shared/monsterFacets.js";
import { facetId, saveFact, SPELL_ACTION_FILTERS, spellFacetLabel } from "../shared/spellFacets.js";
import { SavedStrip } from "./SavedStrip.js";

const EMPTY_SPELL_FACETS = EMPTY_FACETS.spells;
const PHONE_QUERY = "(max-width: 640px)";

/** Marks the history entry a recovery link opens so its first result takes focus. */
const RECOVERY_STATE = { lmRecovery: true };

function subscribePhone(notify: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

function usePhoneWidth(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

/** One collection's secondary facets: the controls, and what is active as short labels. */
interface FacetPanel {
  controls: ReactNode;
  active: string[];
}

/**
 * The phone's home for any collection's secondary facets: a toggle that always
 * shows what is active, a clear action beside it, and the controls beneath.
 */
function FiltersDisclosure({
  active,
  onClear,
  children,
}: {
  active: string[];
  onClear: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <button
        type="button"
        className="filters-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <span>Filters{active.length > 0 && ` (${active.length})`}</span>
        <span className="filters-caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {active.length > 0 && <ActiveFilters active={active} onClear={onClear} />}
      <div
        id={panelId}
        className="filters-panel"
        hidden={!open}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        {children}
      </div>
    </>
  );
}

function ActiveFilters({ active, onClear }: { active: readonly string[]; onClear: () => void }) {
  return (
    <div className="filters-active">
      <span className="filters-summary">{active.join(" · ")}</span>
      <button type="button" className="chip filters-clear" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

function CrBound({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  return (
    <label className="bound-field">
      <span>{label}</span>
      <select
        className="kind-filter"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">any</option>
        {CR_CHOICES.map((cr) => (
          <option key={cr} value={cr}>
            {cr}
          </option>
        ))}
      </select>
    </label>
  );
}

function PriceBound({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className="bound-field">
      <span>{label}</span>
      <select
        className="kind-filter"
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      >
        <option value="">any</option>
        {PRICE_BOUNDS.map((bound) => (
          <option key={bound} value={bound}>
            {priceBoundLabel(bound)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PriceBoundsRow({
  bounds,
  onChange,
}: {
  bounds: { min: number | null; max: number | null };
  onChange: (patch: { min?: number | null; max?: number | null }) => void;
}) {
  return (
    <div className="chip-row bound-row" role="group" aria-label="Filter by price">
      <PriceBound label="Minimum price" value={bounds.min} onChange={(min) => onChange({ min })} />
      <PriceBound label="Maximum price" value={bounds.max} onChange={(max) => onChange({ max })} />
      <span className="bound-hint">The same value twice is an exact price.</span>
    </div>
  );
}

export function SearchPage({ index, search }: { index: RefIndex; search: SearchState }) {
  const { setFilter, saveSnapshot } = search;
  const firstResultRef = useRef<HTMLAnchorElement>(null);

  const counts = useMemo(() => countByCollection(index.entries), [index]);
  const levels = useMemo(() => spellLevelChoices(index.entries), [index]);
  const spellClasses = useMemo(() => spellClassChoices(index.classTags, index.classNames), [index]);
  const featTypes = useMemo(() => featTypeCounts(index.entries), [index]);
  const optionKinds = useMemo(() => optionKindCounts(index.entries), [index]);
  const itemSlots = useMemo(() => itemSlotCounts(index.entries), [index]);

  // A facet value the index doesn't know came from a stale link: show the
  // search without it and rewrite the URL to match.
  const filter = useMemo(
    () =>
      reconcileFilter(search.filter, {
        classTags: index.classTags,
        optionKinds: optionKinds.map((kind) => kind.label),
        itemSlots: itemSlots.map((entry) => entry.slot),
      }),
    [search.filter, index, optionKinds, itemSlots],
  );
  useLayoutEffect(() => {
    if (filter !== search.filter) setFilter(() => filter);
  }, [filter, search.filter, setFilter]);

  const href = searchHref(filter);
  // Present only when this entry was shown before (Back, Forward, a Search
  // link from a detail page, a reload): a return, which must not grab focus.
  const [arrival] = useState(() => readSnapshot(window.history.state, href));
  const [shown, setShown] = useState({ href, limit: arrival?.limit ?? RESULT_PAGE });
  let limit = shown.limit;
  if (shown.href !== href) {
    limit = RESULT_PAGE;
    setShown({ href, limit });
  }
  const showMore = () => setShown({ href, limit: limit + RESULT_PAGE });
  useSearchRestore({ arrival, href, limit, save: saveSnapshot });

  // A recovery link marks its entry; the first row then takes focus, so a
  // keyboard reader lands on the results instead of losing focus with the link.
  // Consume the mark so Back and Forward do not focus again.
  useLayoutEffect(() => {
    const state = window.history.state as { lmRecovery?: boolean } | null;
    if (state?.lmRecovery !== true) return;
    window.history.replaceState(null, "");
    firstResultRef.current?.focus();
  }, [firstResultRef]);

  const results = useMemo(() => searchIndex(index.entries, filter, limit), [index, filter, limit]);

  const browsing = filter.query.trim() === "" && filter.collection === null;

  const setCollection = (collection: CollectionId | null) =>
    setFilter((f) => ({ ...f, collection, facets: keepFacets(f.facets, collection) }));
  const setSpells = (patch: Partial<SpellFacets>) =>
    setFilter((f) => ({ ...f, facets: { ...f.facets, spells: { ...f.facets.spells, ...patch } } }));
  const setMonsters = (patch: Partial<MonsterFacets>) =>
    setFilter((f) => ({
      ...f,
      facets: { ...f.facets, monsters: { ...f.facets.monsters, ...patch } },
    }));
  const setFeatType = (type: string | null) =>
    setFilter((f) => ({ ...f, facets: { ...f.facets, feats: { type } } }));
  const setItems = (patch: Partial<ItemFacets>) =>
    setFilter((f) => ({ ...f, facets: { ...f.facets, items: { ...f.facets.items, ...patch } } }));
  const setWeapons = (patch: Partial<WeaponFacets>) =>
    setFilter((f) => ({
      ...f,
      facets: { ...f.facets, weapons: { ...f.facets.weapons, ...patch } },
    }));
  const setArmors = (patch: Partial<ArmorFacets>) =>
    setFilter((f) => ({
      ...f,
      facets: { ...f.facets, armors: { ...f.facets.armors, ...patch } },
    }));
  const spells = filter.facets.spells;
  const basis = spellBasis(spells, index.classNames);

  const panel = ((): FacetPanel | null => {
    switch (filter.collection) {
      case "spells":
        return {
          active: [
            ...(spells.class === null
              ? []
              : [spellClasses.find((c) => c.tag === spells.class)?.name ?? spells.class]),
            ...(spells.level === null ? [] : [`level ${spells.level}`]),
            ...SPELL_ACTION_FILTERS.flatMap(({ key }) => {
              const value = spells[key];
              return value === null ? [] : [spellFacetLabel(key, value)];
            }),
          ],
          controls: (
            <>
              <div className="chip-row">
                <select
                  className="kind-filter"
                  aria-label="Filter by class"
                  value={spells.class ?? ""}
                  onChange={(e) => setSpells({ class: e.target.value || null })}
                >
                  <option value="">All classes</option>
                  {spellClasses.map(({ tag, name }) => (
                    <option key={tag} value={tag}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="chip-row" role="group" aria-label="Filter by spell level">
                <button
                  type="button"
                  className="chip is-small"
                  aria-pressed={spells.level === null}
                  onClick={() => setSpells({ level: null })}
                >
                  Any level
                </button>
                {levels.map((level) => (
                  <button
                    key={level}
                    type="button"
                    className="chip is-small"
                    aria-pressed={spells.level === level}
                    onClick={() => setSpells({ level })}
                  >
                    {level}
                  </button>
                ))}
              </div>
              <div className="chip-row">
                {SPELL_ACTION_FILTERS.map(({ key, label, any, options }) => (
                  <select
                    key={key}
                    className="kind-filter"
                    aria-label={`Filter by ${label.toLowerCase()}`}
                    value={spells[key] ?? ""}
                    onChange={(e) => setSpells({ [key]: facetId<string>(options, e.target.value) })}
                  >
                    <option value="">{any}</option>
                    {Object.entries(options).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
              {basis && <p className="filter-basis">{basis}</p>}
            </>
          ),
        };
      case "feats":
        return {
          active: filter.facets.feats.type === null ? [] : [filter.facets.feats.type],
          controls: (
            <div className="chip-row" role="group" aria-label="Filter by feat type">
              <button
                type="button"
                className="chip is-small"
                aria-pressed={filter.facets.feats.type === null}
                onClick={() => setFeatType(null)}
              >
                Any type
              </button>
              {featTypes.map(({ featType, count }) => (
                <button
                  key={featType}
                  type="button"
                  className="chip is-small"
                  aria-pressed={filter.facets.feats.type === featType}
                  onClick={() => setFeatType(featType)}
                >
                  {featType}
                  <span className="chip-count">{count}</span>
                </button>
              ))}
            </div>
          ),
        };
      case "monsters": {
        const monsters = filter.facets.monsters;
        return {
          active: monsterActive(monsters),
          controls: (
            <>
              <div
                className="chip-row bound-row"
                role="group"
                aria-label="Filter by challenge rating"
              >
                <CrBound
                  label="Minimum CR"
                  value={monsters.crMin}
                  onChange={(crMin) => setMonsters({ crMin })}
                />
                <CrBound
                  label="Maximum CR"
                  value={monsters.crMax}
                  onChange={(crMax) => setMonsters({ crMax })}
                />
                <span className="bound-hint">The same value twice is an exact CR.</span>
              </div>
              <div className="chip-row">
                <select
                  className="kind-filter"
                  aria-label="Filter by creature type"
                  value={monsters.type ?? ""}
                  onChange={(e) => setMonsters({ type: knownCreatureType(e.target.value || null) })}
                >
                  <option value="">Every type</option>
                  {CREATURE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {creatureTypeLabel(type)}
                    </option>
                  ))}
                </select>
                <select
                  className="kind-filter"
                  aria-label="Filter by size"
                  value={monsters.size ?? ""}
                  onChange={(e) => setMonsters({ size: knownSize(e.target.value || null) })}
                >
                  <option value="">Every size</option>
                  {MONSTER_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                <select
                  className="kind-filter"
                  aria-label="Filter by environment"
                  value={monsters.environment ?? ""}
                  onChange={(e) =>
                    setMonsters({ environment: facetId(ENVIRONMENT_LABELS, e.target.value) })
                  }
                >
                  <option value="">Every environment</option>
                  {ENVIRONMENT_TERMS.map((term) => (
                    <option key={term} value={term}>
                      {ENVIRONMENT_LABELS[term]}
                    </option>
                  ))}
                </select>
              </div>
              {monsters.environment !== null && (
                <p className="filter-basis">
                  An environment match reads the printed terrain: a statblock that says
                  &ldquo;temperate forests or plains&rdquo; counts as both forests and plains.
                </p>
              )}
            </>
          ),
        };
      }
      case "class-options": {
        const kind = filter.facets["class-options"].kind;
        return {
          active: kind === null ? [] : [kind],
          controls: (
            <div className="chip-row">
              <select
                className="kind-filter"
                aria-label="Filter by kind"
                value={kind ?? ""}
                onChange={(e) =>
                  setFilter((f) => ({
                    ...f,
                    facets: { ...f.facets, "class-options": { kind: e.target.value || null } },
                  }))
                }
              >
                <option value="">Every kind</option>
                {optionKinds.map(({ label, plural, count }) => (
                  <option key={label} value={label}>
                    {plural} ({count})
                  </option>
                ))}
              </select>
            </div>
          ),
        };
      }
      case "items": {
        const items = filter.facets.items;
        return {
          active: itemActive(items),
          controls: (
            <>
              <PriceBoundsRow bounds={items} onChange={setItems} />
              <div className="chip-row">
                <select
                  className="kind-filter"
                  aria-label="Filter by slot"
                  value={items.slot ?? ""}
                  onChange={(e) => setItems({ slot: knownItemSlot(e.target.value || null) })}
                >
                  <option value="">Every slot</option>
                  {itemSlots.map(({ slot, count }) => (
                    <option key={slot} value={slot}>
                      {ITEM_SLOT_LABEL[slot]} ({count})
                    </option>
                  ))}
                </select>
                <select
                  className="kind-filter"
                  aria-label="Filter by magic status"
                  value={items.magic ?? ""}
                  onChange={(e) => setItems({ magic: knownItemMagic(e.target.value || null) })}
                >
                  <option value="">Magical and mundane</option>
                  {ITEM_MAGIC_VALUES.map((magic) => (
                    <option key={magic} value={magic}>
                      {ITEM_MAGIC_LABEL[magic]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ),
        };
      }
      case "weapons": {
        const weapons = filter.facets.weapons;
        return {
          active: weaponActive(weapons),
          controls: (
            <>
              <PriceBoundsRow bounds={weapons} onChange={setWeapons} />
              <div className="chip-row">
                <select
                  className="kind-filter"
                  aria-label="Filter by proficiency"
                  value={weapons.proficiency ?? ""}
                  onChange={(e) =>
                    setWeapons({ proficiency: knownWeaponProficiency(e.target.value || null) })
                  }
                >
                  <option value="">Every proficiency</option>
                  {WEAPON_PROFICIENCIES.map((proficiency) => (
                    <option key={proficiency} value={proficiency}>
                      {WEAPON_PROFICIENCY_LABEL[proficiency]}
                    </option>
                  ))}
                </select>
                <select
                  className="kind-filter"
                  aria-label="Filter by weapon category"
                  value={weapons.category ?? ""}
                  onChange={(e) =>
                    setWeapons({ category: knownWeaponCategory(e.target.value || null) })
                  }
                >
                  <option value="">Melee and ranged</option>
                  {WEAPON_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {WEAPON_CATEGORY_LABEL[category]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ),
        };
      }
      case "armors": {
        const armors = filter.facets.armors;
        return {
          active: armorActive(armors),
          controls: (
            <>
              <PriceBoundsRow bounds={armors} onChange={setArmors} />
              <div className="chip-row">
                <select
                  className="kind-filter"
                  aria-label="Filter by armor kind"
                  value={armors.slot ?? ""}
                  onChange={(e) => setArmors({ slot: knownArmorSlot(e.target.value || null) })}
                >
                  <option value="">Armor and shields</option>
                  {ARMOR_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {ARMOR_SLOT_LABEL[slot]}
                    </option>
                  ))}
                </select>
                <select
                  className="kind-filter"
                  aria-label="Filter by proficiency"
                  value={armors.proficiency ?? ""}
                  onChange={(e) =>
                    setArmors({ proficiency: knownArmorProficiency(e.target.value || null) })
                  }
                >
                  <option value="">Every proficiency</option>
                  {ARMOR_PROFICIENCIES.map((proficiency) => (
                    <option key={proficiency} value={proficiency}>
                      {ARMOR_PROFICIENCY_LABEL[proficiency]}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ),
        };
      }
      default:
        return null;
    }
  })();
  const clearFacets = () => setFilter((f) => ({ ...f, facets: keepFacets(f.facets, null) }));

  // A phone keeps the full collection grid for the fresh board and gives the
  // room back to results as soon as there is a query or a scope.
  const phone = usePhoneWidth();
  const compact = phone && !browsing;

  return (
    <div className="search-page">
      <input
        className="search-box"
        type="search"
        autoFocus={arrival === null}
        placeholder="Search rules, spells, feats, gear, monsters…"
        value={filter.query}
        onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && firstResultRef.current) {
            e.preventDefault();
            firstResultRef.current.focus();
          }
        }}
        aria-label="Search the reference"
      />

      {compact ? (
        <div className="compact-bar">
          <select
            className="kind-filter compact-collection"
            aria-label="Filter by collection"
            value={filter.collection ?? ""}
            onChange={(e) => setCollection((e.target.value || null) as CollectionId | null)}
          >
            <option value="">All collections</option>
            {COLLECTIONS.map((collection) => (
              <option key={collection} value={collection}>
                {COLLECTION_LABEL[collection]} ({counts[collection] ?? 0})
              </option>
            ))}
          </select>
          {panel && (
            <FiltersDisclosure key={filter.collection} active={panel.active} onClear={clearFacets}>
              {panel.controls}
            </FiltersDisclosure>
          )}
        </div>
      ) : (
        <>
          <div className="chip-row" role="group" aria-label="Filter by collection">
            <button
              type="button"
              className="chip"
              aria-pressed={filter.collection === null}
              onClick={() => setCollection(null)}
            >
              All
            </button>
            {COLLECTIONS.map((collection) => (
              <button
                key={collection}
                type="button"
                className="chip"
                aria-pressed={filter.collection === collection}
                onClick={() => setCollection(collection)}
              >
                {COLLECTION_LABEL[collection]}
                <span className="chip-count">{counts[collection] ?? 0}</span>
              </button>
            ))}
          </div>
          {panel?.controls}
          {panel &&
            panel.active.length > 0 &&
            (filter.collection === "spells" ||
              filter.collection === "monsters" ||
              filter.collection === "items" ||
              filter.collection === "weapons" ||
              filter.collection === "armors") && (
              <ActiveFilters active={panel.active} onClear={clearFacets} />
            )}
        </>
      )}

      {browsing ? (
        <BrowseBoards index={index} />
      ) : (
        <ResultList
          entries={results.entries}
          total={results.total}
          filter={filter}
          index={index}
          firstResultRef={firstResultRef}
          spells={filter.collection === "spells" ? spells : EMPTY_SPELL_FACETS}
          classNames={index.classNames}
          showMore={showMore}
        />
      )}
    </div>
  );
}

function ResultList({
  entries,
  total,
  filter,
  index,
  firstResultRef,
  spells,
  classNames,
  showMore,
}: {
  entries: IndexEntry[];
  total: number;
  filter: SearchFilter;
  index: RefIndex;
  firstResultRef: RefObject<HTMLAnchorElement | null>;
  /** The active spell facets, which decide how a spell row words its levels. */
  spells: SpellFacets;
  classNames: Record<string, string>;
  showMore: () => void;
}) {
  const empty = useMemo(
    () => (total === 0 ? explainEmptyResults(index.entries, filter, index.classNames) : null),
    [total, index, filter],
  );
  const recover = (event: MouseEvent<HTMLAnchorElement>, next: SearchFilter) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigateHash(searchHref(next), RECOVERY_STATE);
  };

  const query = filter.query.trim();
  const summary =
    empty === null
      ? `${total} ${total === 1 ? "result" : "results"}${query === "" ? "" : ` for “${query}”`}.`
      : empty.message +
        (empty.suggestion === null ? "" : ` Did you mean “${empty.suggestion.name}”?`) +
        (empty.hint === null ? "" : ` ${empty.hint}`);

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {summary}
      </p>
      {empty !== null ? (
        <EmptyResults empty={empty} onRecover={recover} />
      ) : (
        <>
          <ul className="result-list">
            {entries.map((entry, i) => (
              <li key={rowKey(entry)}>
                <a
                  className="result"
                  href={detailHref(entry.collection, entry.id, entry.anchor)}
                  data-restore={rowKey(entry)}
                  ref={i === 0 ? firstResultRef : undefined}
                >
                  <span className="result-name">{entry.name}</span>
                  <span className={`badge is-${entry.collection}`}>
                    {COLLECTION_BADGE[entry.collection]}
                  </span>
                  <span className="result-facet">
                    {entry.facet}
                    {entry.collection === "spells" && !entry.anchor && (
                      <SpellFacts entry={entry} spells={spells} classNames={classNames} />
                    )}
                    {entry.collection === "monsters" && <MonsterFacts entry={entry} />}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {total > entries.length && (
            <p className="notice more-row">
              <button type="button" className="btn-ghost" onClick={showMore}>
                Show {Math.min(RESULT_PAGE, total - entries.length)} more
              </button>
              {total - entries.length} left. Typing narrows it down.
            </p>
          )}
        </>
      )}
    </>
  );
}

function EmptyResults({
  empty,
  onRecover,
}: {
  empty: EmptySearch;
  onRecover: (event: MouseEvent<HTMLAnchorElement>, next: SearchFilter) => void;
}) {
  const suggestion = empty.suggestion;
  return (
    <div className="empty-results">
      <p className="empty-message">{empty.message}</p>
      {empty.actions.length > 0 && (
        <div className="chip-row empty-actions" role="group" aria-label="Ways to widen the search">
          {empty.actions.map((action) => (
            <a
              key={action.label}
              className="chip"
              href={searchHref(action.filter)}
              onClick={(event) => onRecover(event, action.filter)}
            >
              {action.label}
              {action.count !== undefined && <span className="chip-count">{action.count}</span>}
            </a>
          ))}
        </div>
      )}
      {suggestion !== null && (
        <p className="empty-hint">
          Did you mean{" "}
          <a
            className="empty-suggestion"
            href={searchHref(suggestion.filter)}
            onClick={(event) => onRecover(event, suggestion.filter)}
          >
            “{suggestion.name}”
          </a>
          ?{" "}
          <span className="empty-count">
            {suggestion.count} {suggestion.count === 1 ? "result" : "results"}
          </span>
        </p>
      )}
      {empty.hint !== null && <p className="empty-hint">{empty.hint}</p>}
    </div>
  );
}

function SpellFacts({
  entry,
  spells,
  classNames,
}: {
  entry: IndexEntry;
  spells: SpellFacets;
  classNames: Record<string, string>;
}) {
  const parts = spellRowLevels(entry, spells, classNames);
  return (
    <>
      {spells.time !== null && <> · {spellFacetLabel("time", spells.time)}</>}
      {spells.save !== null && <> · {saveFact(spells.save)}</>}
      {parts.map((part, i) => (
        <span key={part.text}>
          {i === 0 ? " · " : ", "}
          {part.emphasis ? <strong className="spell-level-hit">{part.text}</strong> : part.text}
        </span>
      ))}
    </>
  );
}

/** The terrain a statblock names, so two monsters at the same CR and type stay distinguishable. */
function MonsterFacts({ entry }: { entry: IndexEntry }) {
  const terms = monsterEnvironmentTerms(entry.monsterBits ?? 0).filter((term) => term !== "any");
  if (terms.length === 0) return null;
  return <> · {terms.map((term) => ENVIRONMENT_LABELS[term]).join(", ")}</>;
}

/**
 * The zero-keystroke view: the two collections small enough to browse.
 * Conditions are the table's most-asked lookup; the rules chapters are where
 * to start when you don't know a name to search for.
 */
function BrowseBoards({ index }: { index: RefIndex }) {
  const conditions = useMemo(
    () =>
      index.entries
        .filter((e) => e.collection === "conditions")
        .sort((a, b) => a.name.localeCompare(b.name)),
    [index],
  );
  const chapters = useMemo(() => {
    const names = new Map(
      index.entries
        .filter((e) => e.collection === "rules" && e.anchor === undefined)
        .map((e) => [e.id, e.name]),
    );
    return index.rulesChapters.flatMap((id) => {
      const name = names.get(id);
      return name === undefined ? [] : [{ id, name }];
    });
  }, [index]);

  return (
    <>
      <SavedStrip index={index} />
      <Board title="Rules">
        {chapters.map((chapter) => (
          <BoardTile key={chapter.id} href={detailHref("rules", chapter.id)} name={chapter.name} />
        ))}
      </Board>
      <Board title="Conditions">
        {conditions.map((entry) => (
          <BoardTile key={entry.id} href={detailHref("conditions", entry.id)} name={entry.name} />
        ))}
      </Board>
    </>
  );
}

function Board({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="board">
      <h2 className="board-title">{title}</h2>
      <ul className="board-grid">{children}</ul>
    </section>
  );
}

function BoardTile({ href, name }: { href: string; name: string }) {
  return (
    <li>
      <a className="board-tile" href={href} data-restore={href}>
        {name}
      </a>
    </li>
  );
}
