import type {
  ArmorRef,
  Feat,
  Item,
  Monster,
  MonsterTemplate,
  RuleEntry,
  WeaponRef,
} from "@pf1/schema";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConditionDef } from "@pf1/engine";

import type { SearchState } from "../hooks/useSearchState.js";
import { recordSavedRecent } from "../hooks/useSaved.js";
import { printHref } from "../hooks/useHashRoute.js";
import { usePrintReturn } from "../hooks/usePrintReturn.js";
import { loadEntry, type AnyEntry } from "../data/loader.js";
import { EMPTY_FILTER } from "../model/search.js";
import { searchHref } from "../model/searchUrl.js";
import { savedEntryRef } from "../model/savedStore.js";
import type { CollectionOrigin } from "../model/searchHistory.js";
import type { ClassOptionEntry } from "../shared/classOptions.js";
import { COLLECTION_BADGE, type CollectionId } from "../shared/collections.js";
import type { RefIndex } from "../shared/indexCodec.js";
import type { SpellEntry } from "../shared/spellEntry.js";
import { AddToCollection } from "./AddToCollection.js";
import { ClassOptionView } from "./ClassOptionView.js";
import { CollectionBackLink } from "./CollectionBackLink.js";
import { conditionNames, ConditionView } from "./ConditionView.js";
import { FeatView } from "./FeatView.js";
import { ArmorView, ItemView, WeaponView } from "./GearView.js";
import { MonsterDetail, MonsterTemplateView } from "./MonsterView.js";
import { PrintLink } from "./PrintLink.js";
import { RelatedRules } from "./RelatedRules.js";
import { RuleTrail, RuleView } from "./RuleView.js";
import { SaveToggle } from "./SaveToggle.js";
import { SpellView } from "./SpellView.js";

type State =
  | { status: "loading" }
  | { status: "missing"; route: string }
  | { status: "error"; route: string; message: string }
  | { status: "ready"; route: string; entry: AnyEntry };

export function DetailPage({
  index,
  collection,
  id,
  section,
  cl,
  search,
  collectionOrigin,
}: {
  index: RefIndex;
  collection: CollectionId;
  id: string;
  section?: string;
  /** Caster level a spell page opens at; ignored for other collections. */
  cl?: number;
  search: SearchState;
  collectionOrigin?: CollectionOrigin | null;
}) {
  const route = `${collection}/${id}`;
  const [loaded, setLoaded] = useState<State>({ status: "loading" });
  const names = useMemo(() => conditionNames(index.entries), [index]);

  useEffect(() => {
    let live = true;
    setLoaded({ status: "loading" });
    loadEntry(index, collection, id).then(
      (entry) => {
        if (!live) return;
        setLoaded(entry ? { status: "ready", route, entry } : { status: "missing", route });
      },
      (err: unknown) => {
        if (!live) return;
        setLoaded({
          status: "error",
          route,
          message: err instanceof Error ? err.message : String(err),
        });
      },
    );
    return () => {
      live = false;
    };
  }, [index, collection, id, route]);

  // Effects run after render, so a hash change hands us the NEXT route's
  // collection while state still holds the PREVIOUS route's entry — long enough
  // to render a condition through the feat view and throw. Anything not stamped
  // with the current route is still loading, whatever it says.
  const state: State =
    loaded.status !== "loading" && loaded.route !== route ? { status: "loading" } : loaded;
  usePrintReturn(state.status === "ready", window.location.hash);

  // A recent is a lookup that actually opened: missing and failed loads leave no
  // trace. The rules contents page is a browse board, not an entry, so it stays
  // out. One per load: paging the jump list records the section the page opened
  // on, not every section as its own lookup.
  const rulesRoot = collection === "rules" && id === index.rulesRoot;
  const readyEntry = state.status === "ready" ? state.entry : null;
  const saveRef = useMemo(() => {
    if (readyEntry === null || rulesRoot) return null;
    const sectionTitle =
      section && "sections" in readyEntry
        ? readyEntry.sections.find((candidate) => candidate.id === section)?.title
        : undefined;
    return savedEntryRef(index, collection, id, section, sectionTitle ?? readyEntry.name);
  }, [readyEntry, rulesRoot, index, collection, id, section]);
  const recorded = useRef<AnyEntry | null>(null);
  useEffect(() => {
    if (recorded.current === readyEntry) return;
    recorded.current = readyEntry;
    if (saveRef) recordSavedRecent(saveRef);
  }, [readyEntry, saveRef]);

  if (state.status === "loading") return <p className="notice">Loading…</p>;
  if (state.status === "missing") {
    // A link made against other data (the sheet's pin differs) still names the entry.
    const guess = id.replace(/-+/g, " ").trim();
    return (
      <p className="notice is-error">
        No {COLLECTION_BADGE[collection].toLowerCase()} with id <code>{id}</code>.{" "}
        {guess !== "" && (
          <>
            <a href={searchHref({ ...EMPTY_FILTER, query: guess })}>Search for “{guess}”</a>
            {" or "}
          </>
        )}
        <a href={search.returnHref} onClick={search.returnToSearch}>
          back to search
        </a>
      </p>
    );
  }
  if (state.status === "error") {
    return <p className="notice is-error">Could not load that entry: {state.message}</p>;
  }

  // A rules page carries its own place in the book; the trail replaces the back link.
  const rule = collection === "rules" && id !== index.rulesRoot ? (state.entry as RuleEntry) : null;

  return (
    <article className="detail">
      {collectionOrigin && <CollectionBackLink origin={collectionOrigin} />}
      {rule ? (
        <RuleTrail path={rule.path} />
      ) : !collectionOrigin ? (
        <a className="back-link" href={search.returnHref} onClick={search.returnToSearch}>
          ← Search
        </a>
      ) : null}
      <div className="detail-head">
        <h1 className="detail-title">
          {state.entry.name}
          {collection !== "rules" && (
            <span className={`badge is-${collection}`}>{COLLECTION_BADGE[collection]}</span>
          )}
        </h1>
        <div className="detail-actions">
          {saveRef !== null && (
            <>
              <SaveToggle savedRef={saveRef} name={saveRef.label ?? state.entry.name} />
              <AddToCollection savedRef={saveRef} name={saveRef.label ?? state.entry.name} />
            </>
          )}
          {collection !== "spells" && (
            <PrintLink
              href={printHref({
                kind: "entry",
                collection,
                id,
                section: collection === "rules" ? section : undefined,
              })}
            />
          )}
        </div>
      </div>
      <DetailBody
        index={index}
        collection={collection}
        entry={state.entry}
        ladders={index.ladders}
        names={names}
        classNames={index.classNames}
        section={section}
        cl={cl}
      />
      <RelatedRules collection={collection} id={state.entry.id} index={index} />
    </article>
  );
}

/**
 * The shard is plain JSON, so the collection in the route — not anything on the
 * value — is what says which shape came back. Each branch asserts the shape the
 * generator wrote into that collection's shards.
 */
function DetailBody({
  index,
  collection,
  entry,
  ladders,
  names,
  classNames,
  section,
  cl,
}: {
  index: RefIndex;
  collection: CollectionId;
  entry: AnyEntry;
  ladders: string[][];
  names: Map<string, string>;
  classNames: Record<string, string>;
  section?: string;
  cl?: number;
}) {
  switch (collection) {
    case "spells":
      // Keyed so a caster-level edit belongs to the spell it was typed on, and
      // a link to the same spell at another level starts over.
      return (
        <SpellView
          key={`${entry.id}:${cl ?? ""}`}
          spell={entry as SpellEntry}
          classNames={classNames}
          initialCasterLevel={cl}
        />
      );
    case "feats":
      // Keyed so the "Show all" expansion belongs to the feat it was opened on.
      return <FeatView key={entry.id} feat={entry as Feat} index={index} />;
    case "weapons":
      return <WeaponView weapon={entry as WeaponRef} />;
    case "armors":
      return <ArmorView armor={entry as ArmorRef} />;
    case "items":
      return <ItemView item={entry as Item} />;
    case "conditions":
      return <ConditionView condition={entry as ConditionDef} ladders={ladders} names={names} />;
    case "monsters":
      // Keyed so tracker state (captured per monster id on mount) never leaks
      // across a monster-to-monster navigation.
      return <MonsterDetail key={entry.id} monster={entry as Monster} />;
    case "monster-templates":
      return <MonsterTemplateView template={entry as MonsterTemplate} />;
    case "rules":
      return <RuleView rule={entry as RuleEntry} section={section} />;
    case "class-options":
      return <ClassOptionView option={entry as ClassOptionEntry} section={section} />;
  }
}
