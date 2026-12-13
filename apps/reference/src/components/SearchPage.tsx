import { useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";

import { detailHref } from "../hooks/useHashRoute.js";
import { useSearchRestore } from "../hooks/useSearchRestore.js";
import type { SearchState } from "../hooks/useSearchState.js";
import {
  countByCollection,
  featTypeCounts,
  optionKindCounts,
  RESULT_PAGE,
  searchIndex,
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

const EMPTY_SPELL_FACETS = EMPTY_FACETS.spells;
import {
  COLLECTION_BADGE,
  COLLECTION_LABEL,
  COLLECTIONS,
  type CollectionId,
} from "../shared/collections.js";
import type { IndexEntry, RefIndex } from "../shared/indexCodec.js";

export function SearchPage({ index, search }: { index: RefIndex; search: SearchState }) {
  const { setFilter, saveSnapshot } = search;
  const firstResultRef = useRef<HTMLAnchorElement>(null);

  const counts = useMemo(() => countByCollection(index.entries), [index]);
  const levels = useMemo(() => spellLevelChoices(index.entries), [index]);
  const spellClasses = useMemo(() => spellClassChoices(index.classTags, index.classNames), [index]);
  const featTypes = useMemo(() => featTypeCounts(index.entries), [index]);
  const optionKinds = useMemo(() => optionKindCounts(index.entries), [index]);

  // A facet value the index doesn't know came from a stale link: show the
  // search without it and rewrite the URL to match.
  const filter = useMemo(
    () =>
      reconcileFilter(search.filter, {
        classTags: index.classTags,
        optionKinds: optionKinds.map((kind) => kind.label),
      }),
    [search.filter, index, optionKinds],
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

  const results = useMemo(() => searchIndex(index.entries, filter, limit), [index, filter, limit]);

  const browsing = filter.query.trim() === "" && filter.collection === null;

  const setCollection = (collection: CollectionId | null) =>
    setFilter((f) => ({ ...f, collection, facets: keepFacets(f.facets, collection) }));
  const setSpells = (patch: Partial<SpellFacets>) =>
    setFilter((f) => ({ ...f, facets: { ...f.facets, spells: { ...f.facets.spells, ...patch } } }));
  const setFeatType = (type: string | null) =>
    setFilter((f) => ({ ...f, facets: { ...f.facets, feats: { type } } }));
  const spells = filter.facets.spells;
  const basis = spellBasis(spells, index.classNames);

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

      {filter.collection === "spells" && (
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
          {basis && <p className="filter-basis">{basis}</p>}
        </>
      )}

      {filter.collection === "feats" && (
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
      )}

      {filter.collection === "class-options" && (
        <div className="chip-row">
          <select
            className="kind-filter"
            aria-label="Filter by kind"
            value={filter.facets["class-options"].kind ?? ""}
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
      )}

      {browsing ? (
        <BrowseBoards index={index} />
      ) : (
        <ResultList
          entries={results.entries}
          total={results.total}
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
  firstResultRef,
  spells,
  classNames,
  showMore,
}: {
  entries: IndexEntry[];
  total: number;
  firstResultRef: Ref<HTMLAnchorElement>;
  /** The active spell facets, which decide how a spell row words its levels. */
  spells: SpellFacets;
  classNames: Record<string, string>;
  showMore: () => void;
}) {
  if (entries.length === 0) return <p className="notice">No matches.</p>;
  return (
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
                  <SpellLevels entry={entry} spells={spells} classNames={classNames} />
                )}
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
  );
}

function SpellLevels({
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
      {parts.map((part, i) => (
        <span key={part.text}>
          {i === 0 ? " · " : ", "}
          {part.emphasis ? <strong className="spell-level-hit">{part.text}</strong> : part.text}
        </span>
      ))}
    </>
  );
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
