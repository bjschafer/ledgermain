import type { ReactNode } from "react";
import { useMemo, useRef, useState } from "react";

import type { RefData } from "@pf1/schema";

import { schoolLabel } from "../../model/spellcasting.js";
import { undercastGrant, undercastGrantLabel } from "../../model/undercasting.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import type { SpellEntry, SpellFilter } from "../../model/spellSearch.js";
import {
  EMPTY_SPELL_FILTER,
  filterSpells,
  groupSpellsByLevel,
  isFilterActive,
  levelsOf,
  schoolsOf,
} from "../../model/spellSearch.js";
import { spellListReferenceHref } from "../../model/referenceLinks.js";
import { Dialog } from "../Dialog.js";
import { PaneScrollTop } from "../PaneScrollTop.js";
import { ReferenceEntryLink } from "../ReferenceEntryLink.js";
import { PickerPanes, usePickerPanes } from "../PickerPanes.js";
import { SpellDetail } from "../SpellDetail.js";
import { SearchMiss } from "./SearchMiss.js";
import { Caret } from "../Caret.js";

const levelName = (level: number) => (level === 0 ? "Cantrips" : `Level ${level}`);

/**
 * The full-screen spellbook editor. The builder panel is sized to *display* a
 * known list; picking from a class list of several hundred spells is a
 * different job, and it gets the whole viewport: filters across the top, the
 * class list on the left, and your known list on the right so an add lands
 * somewhere visible without scrolling the source list away.
 *
 * `onToggle` is undefined for a caster that prepares from the whole class list
 * (cleric, druid): there's nothing to add or remove, so the known pane is
 * dropped and the browse pane takes the full width as a reference view.
 * Narrow screens show one pane at a time (see `PickerPanes`).
 */
export function SpellManager({
  casterTag,
  casterName,
  knownLabel,
  entries,
  known,
  onToggle,
  knownLimits,
  knownCountByLevel,
  isSpontaneous,
  unlockClassLevelByLevel,
  refData,
  abilityMod,
  casterLevel,
  onClose,
}: {
  casterTag: string;
  casterName: string;
  knownLabel: string;
  /** The full class spell list (cantrips excluded when the class grants them all). */
  entries: SpellEntry[];
  known: Set<string>;
  /** Omit for a prepares-from-class-list caster — makes this a read-only browser. */
  onToggle?: (id: string) => void;
  knownLimits: Map<number, number>;
  knownCountByLevel: Map<number, number>;
  isSpontaneous: boolean;
  /**
   * Class level each spell level unlocks at (spontaneous casters only) — a
   * level absent from `knownLimits` but present here is above the caster's
   * current reach, not merely at/over the soft known-spell cap; see the
   * `locked` computation in {@link SpellRow} below.
   */
  unlockClassLevelByLevel: Map<number, number>;
  refData: RefData;
  abilityMod: number;
  casterLevel: number;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<SpellFilter>(EMPTY_SPELL_FILTER);
  const editable = onToggle !== undefined;
  const panes = usePickerPanes();
  const browseBody = useRef<HTMLDivElement>(null);
  const knownBody = useRef<HTMLDivElement>(null);

  const schools = useMemo(() => schoolsOf(entries, schoolLabel), [entries]);
  const levels = useMemo(() => levelsOf(entries), [entries]);

  const matches = useMemo(() => filterSpells(entries, filter), [entries, filter]);
  const browseGroups = useMemo(() => groupSpellsByLevel(matches), [matches]);

  const knownGroups = useMemo(
    () => groupSpellsByLevel(entries.filter((e) => known.has(e.id))),
    [entries, known],
  );

  const filtered = isFilterActive(filter);
  const set = (patch: Partial<SpellFilter>) => setFilter((f) => ({ ...f, ...patch }));

  return (
    <Dialog
      title={`${casterName} ${knownLabel.toLowerCase()}`}
      subtitle={
        editable
          ? `${known.size} known · ${entries.length} on the ${casterName} list`
          : `${entries.length} spells on the ${casterName} list`
      }
      onClose={onClose}
      right={
        <>
          <ReferenceEntryLink
            href={spellListReferenceHref(refData, casterTag, filter.level)}
            subject={`${casterName} spell list${filter.level === null ? "" : `, level ${filter.level}`}`}
            label="Browse in Reference"
          />
          <span className="dialog-esc-hint">esc to close</span>
        </>
      }
    >
      <div className="spell-manager">
        <div className="spell-manager-filters">
          <input
            className="search"
            type="text"
            placeholder={`Search the ${casterName} spell list…`}
            value={filter.query}
            onChange={(e) => set({ query: e.target.value })}
            aria-label="Search spells"
            autoFocus
          />
          <select
            className="spell-facet"
            value={filter.school ?? ""}
            onChange={(e) => set({ school: e.target.value || null })}
            aria-label="Filter by school"
          >
            <option value="">All schools</option>
            {schools.map((s) => (
              <option key={s} value={s}>
                {schoolLabel(s)}
              </option>
            ))}
          </select>
          <select
            className="spell-facet"
            value={filter.level ?? ""}
            onChange={(e) => set({ level: e.target.value === "" ? null : Number(e.target.value) })}
            aria-label="Filter by spell level"
          >
            <option value="">All levels</option>
            {levels.map((l) => (
              <option key={l} value={l}>
                {levelName(l)}
              </option>
            ))}
          </select>
          {filtered && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setFilter(EMPTY_SPELL_FILTER)}
            >
              clear
            </button>
          )}
        </div>

        <PickerPanes
          state={panes}
          chosenCount={known.size}
          browseLabel="Spell list"
          chosenLabel={knownLabel}
          browse={
            <>
              <div className="spell-pane-head">
                <span className="spell-pane-title">{filtered ? "Matches" : "Spell list"}</span>
                <span className="spell-pane-count">{matches.length}</span>
              </div>
              <div className="spell-pane-body" ref={browseBody}>
                {browseGroups.length === 0 ? (
                  filter.query.trim() ? (
                    <SearchMiss query={filter.query.trim()} picker="spells" />
                  ) : (
                    <div className="empty">No spells match.</div>
                  )
                ) : (
                  browseGroups.map((g) => (
                    <ManagerLevelGroup
                      key={g.level}
                      storageKey={`spell-manager:browse:${casterTag}:${g.level}`}
                      label={levelName(g.level)}
                      count={g.entries.length}
                    >
                      {g.entries.map((sp) => {
                        const isKnown = known.has(sp.id);
                        // A level absent from `knownLimits` for a spontaneous
                        // caster is above her current max castable level (the
                        // class table hasn't reached it yet) — distinct from
                        // merely being at/over the soft known-spell cap below,
                        // this one hard-blocks adding: prepared casters may plan
                        // ahead onto a future spellbook page, but a spontaneous
                        // caster can't learn a spell she can't yet cast at all.
                        const locked = isSpontaneous && !isKnown && !knownLimits.has(sp.level);
                        return (
                          <SpellRow
                            key={sp.id}
                            spell={sp}
                            refData={refData}
                            abilityMod={abilityMod}
                            casterLevel={casterLevel}
                            isKnown={isKnown}
                            onToggle={onToggle}
                            locked={locked}
                            lockedHint={
                              locked
                                ? lockedHint(casterName, unlockClassLevelByLevel.get(sp.level))
                                : undefined
                            }
                            overLimit={
                              isSpontaneous &&
                              !isKnown &&
                              !locked &&
                              (knownCountByLevel.get(sp.level) ?? 0) >=
                                (knownLimits.get(sp.level) ?? 0)
                            }
                            limitNote={limitNote(
                              sp.level,
                              knownCountByLevel.get(sp.level) ?? 0,
                              knownLimits.get(sp.level),
                            )}
                          />
                        );
                      })}
                    </ManagerLevelGroup>
                  ))
                )}
              </div>
              <PaneScrollTop targetRef={browseBody} label="Back to top of the spell list" />
            </>
          }
          chosen={
            editable ? (
              <>
                <div className="spell-pane-head">
                  <span className="spell-pane-title">{knownLabel}</span>
                  <span className="spell-pane-count">{known.size}</span>
                </div>
                <div className="spell-pane-body" ref={knownBody}>
                  {knownGroups.length === 0 ? (
                    <div className="empty">
                      {panes.narrow ? (
                        <>
                          Nothing chosen yet.{" "}
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => panes.setPane("browse")}
                          >
                            Browse spells
                          </button>
                        </>
                      ) : (
                        "Nothing here yet. Search on the left and add a spell."
                      )}
                    </div>
                  ) : (
                    knownGroups.map((g) => {
                      const limit = knownLimits.get(g.level);
                      const count = knownCountByLevel.get(g.level) ?? g.entries.length;
                      return (
                        <ManagerLevelGroup
                          key={g.level}
                          storageKey={`spell-manager:known:${casterTag}:${g.level}`}
                          label={levelName(g.level)}
                          count={g.entries.length}
                          badge={
                            isSpontaneous && limit !== undefined ? (
                              <span
                                className={`spell-known-count${
                                  count > limit ? " is-over" : count >= limit ? " is-full" : ""
                                }`}
                              >
                                {count}/{limit} known
                              </span>
                            ) : null
                          }
                        >
                          {g.entries.map((sp) => (
                            <SpellRow
                              key={sp.id}
                              spell={sp}
                              refData={refData}
                              abilityMod={abilityMod}
                              casterLevel={casterLevel}
                              isKnown
                              onToggle={onToggle}
                            />
                          ))}
                        </ManagerLevelGroup>
                      );
                    })
                  )}
                </div>
                <PaneScrollTop
                  targetRef={knownBody}
                  label={`Back to top of ${knownLabel.toLowerCase()}`}
                />
              </>
            ) : undefined
          }
        />
      </div>
    </Dialog>
  );
}

/**
 * A collapsible spell level within a manager pane, matching the builder
 * panel's level groups. Collapse is persisted per pane and caster, so the two
 * panes collapse independently — they're different lists.
 *
 * A collapsed group keeps its count in the heading, so a search whose only
 * matches land in a collapsed level still reads as "LEVEL 3 · 1" rather than
 * looking like no results.
 */
function ManagerLevelGroup({
  storageKey,
  label,
  count,
  badge,
  children,
}: {
  storageKey: string;
  label: string;
  count: number;
  badge?: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, toggle] = useCollapsed(storageKey, false);
  return (
    <div className="spell-level-group">
      <div
        className={`spell-level-head is-collapsible${collapsed ? " is-collapsed" : ""}`}
        onClick={toggle}
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") toggle();
        }}
      >
        <span className="spell-level-label">{label}</span>
        {badge}
        <span className="spell-level-count">{count}</span>
        <Caret open={!collapsed} />
      </div>
      {!collapsed && children}
    </div>
  );
}

function limitNote(level: number, count: number, limit: number | undefined): string | undefined {
  if (limit === undefined || count < limit) return undefined;
  return `You already know ${count}/${limit} level-${level} spells: adding more exceeds your known limit.`;
}

/** Tooltip for a locked (not-yet-castable) spell level's disabled Add button. */
function lockedHint(casterName: string, unlockClassLevel: number | undefined): string {
  return unlockClassLevel === undefined
    ? `Not yet castable at your ${casterName} level.`
    : `Unlocks at ${casterName} level ${unlockClassLevel}.`;
}

function SpellRow({
  spell,
  refData,
  abilityMod,
  casterLevel,
  isKnown,
  onToggle,
  overLimit = false,
  limitNote,
  locked = false,
  lockedHint,
}: {
  spell: SpellEntry;
  refData: RefData;
  abilityMod: number;
  casterLevel: number;
  isKnown: boolean;
  onToggle?: (id: string) => void;
  overLimit?: boolean;
  limitNote?: string;
  /** Above the caster's current max castable spell level: Add is hard-blocked (spontaneous casters only). */
  locked?: boolean;
  lockedHint?: string;
}) {
  const data = refData.spells[spell.id];
  const grant = isKnown ? undercastGrant(refData, spell.id) : undefined;
  return (
    <div className={`pick-row${isKnown ? " is-selected" : ""}`}>
      <div className="pmain">
        <div className="pname">{spell.name}</div>
        {/* School/level and the details toggle share a line — the browse pane
            is a long list, and two stacked 10px mono lines per row cost about
            a fifth of the visible rows. */}
        <div className="spell-row-sub">
          {spell.school && (
            <span className="spell-row-meta">
              {schoolLabel(spell.school)} · {levelName(spell.level).toLowerCase()}
            </span>
          )}
          {data && (
            <SpellDetail
              spell={data}
              spellLevel={spell.level}
              abilityMod={abilityMod}
              casterLevel={casterLevel}
            />
          )}
        </div>
        {grant && <p className="hint spell-undercast-note">{undercastGrantLabel(grant)}</p>}
      </div>
      {onToggle && (
        <button
          type="button"
          className={`pick-btn ${isKnown ? "remove" : "add"}`}
          onClick={() => onToggle(spell.id)}
          disabled={locked}
          title={locked ? lockedHint : overLimit ? limitNote : undefined}
        >
          {isKnown ? "Remove" : locked ? "Locked" : overLimit ? "Add (over limit)" : "Add"}
        </button>
      )}
    </div>
  );
}
