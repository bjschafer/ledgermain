import { useMemo, useState } from "react";

import {
  classFeatureLevel,
  ALIGNMENT_LABELS,
  mergedWitchPatronCatalog,
  type MergedWitchPatronEntry,
} from "@pf1/engine";
import type { CharacterDoc, RefData } from "@pf1/schema";

import { patronAlignmentWarning } from "../../model/alignment.js";
import {
  setWitchPatron,
  setWitchPatronOriginalAlignment,
  setWitchPatronTheme,
} from "../../model/doc.js";
import { patronSpellsKnown } from "../../model/spellcasting.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import { Caret } from "../Caret.js";
import { Explainer } from "../Explainer.js";
import { FeatureDescription } from "./ClassFeaturesList.js";
import { ChoiceBrowseHead } from "./ChoiceSummary.js";

type Updater = (fn: (doc: CharacterDoc) => CharacterDoc) => void;

interface PatronPickerProps {
  doc: CharacterDoc;
  refData: RefData;
  update: Updater;
}

const CATEGORY_LABEL: Record<string, string> = { basic: "Basic", unique: "Unique" };

function patronSearchText(p: MergedWitchPatronEntry): string {
  return `${p.name} ${p.description ?? ""}`.toLowerCase();
}

/**
 * One-line, unleveled summary for a row that isn't the current selection — the
 * full level-ordered breakdown only renders once a row is chosen (see the
 * component doc comment). Spells are separated by `·` rather than commas
 * because a compendium spell name carries its own comma ("Cat's Grace, Mass"),
 * and a comma-joined list reads as twice as many spells as it holds.
 */
function patronRowSummary(p: MergedWitchPatronEntry): string {
  if (p.themeInfo) {
    return `Grants the ${p.themeInfo.grantedHex} hex. Themes: ${p.themeInfo.availableThemes.join(", ")}`;
  }
  if (p.bonusSpells.length > 0) {
    return p.bonusSpells.map((sp) => sp.name).join(" · ");
  }
  return "No structured bonus-spell data for this patron.";
}

/** A patron's level-ordered bonus spells; `patronLevels` marks the ones a unique patron swaps in over its theme's. */
function PatronSpellList({
  refData,
  patronTag,
  themeTag,
  witchLevel,
  patronLevels,
}: {
  refData: RefData;
  patronTag: string;
  themeTag?: string;
  witchLevel: number;
  patronLevels?: ReadonlySet<number>;
}) {
  return (
    <ul className="mystery-bonus-spells">
      {patronSpellsKnown(refData, patronTag, 18, themeTag).map((sp) => (
        <li key={`${sp.level}-${sp.id}`}>
          <span className="cf-level">Witch Lv {sp.level}</span>{" "}
          <span className="cf-name">
            {sp.name}
            {patronLevels?.has(sp.level) ? " (from your patron)" : ""}
            {sp.level > witchLevel && witchLevel > 0 ? " (not yet unlocked)" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Witch patron selection: a searchable card list, one row per published
 * patron, following `HexPicker`/`ImplementPicker`'s `.search` + `.scroll` +
 * `.pick-row` shape rather than a bare `<select>` (61 entries is too many for
 * a dropdown to browse). PF1 grants exactly one patron, chosen at L1, never
 * changed thereafter — picking a row replaces the current choice; picking the
 * already-chosen row clears it. Free-choice: no vendored patron-to-witch
 * mapping exists, so validation is "soft warning only" per the project's
 * hybrid-prereqs philosophy — same posture as `MysteryPicker`/`BloodlinePicker`.
 *
 * Browses the FULL published catalog (`mergedWitchPatronCatalog`), sorted by
 * the vendored "basic"/"unique" `category` with the current pick first. Only
 * "unique" gets a pill: nearly every basic patron is modeled, so a badge on
 * 52 of 61 rows would carry no information — which is also why this picker
 * skips the `badge-modeled` "M" its siblings use.
 *
 * - 52 "basic" patrons (17 hand-verified against the published rules, ~35
 *   more with a progression the engine's parser extracted from the vendored
 *   prose — see `@pf1/engine` `witch-patrons.ts`'s doc comment) all carry a
 *   real bonus-spell progression: one spell added to the familiar's known
 *   list at witch level 2 and every two levels thereafter, shown
 *   level-ordered once the row is chosen (via `patronSpellsKnown`).
 * - 9 "unique" patrons are themed TEMPLATES, not a 9-spell list: each grants
 *   a named hex at 1st level, imposes a drawback, and restricts you to a
 *   small set of "Available Patron Themes" whose own progression it
 *   overrides at a few levels. Once chosen, the row offers those themes as
 *   chips (`build.witchPatronTheme`); the picked theme's progression, with
 *   the overrides swapped in, is what `patronSpellsKnown` returns. The hex is
 *   granted by the engine on top of the hex budget.
 */
export function PatronPicker({ doc, refData, update }: PatronPickerProps) {
  const isWitch = doc.identity.classes.some((c) => c.tag === "witch");
  const [query, setQuery] = useState("");
  const [collapsed, toggleCollapsed] = useCollapsed("subsection:Patron", false);
  const [browsing, setBrowsing] = useState(false);

  const catalog = useMemo(() => mergedWitchPatronCatalog(refData), [refData]);
  const chosen = doc.build.witchPatron ?? "";
  const chosenDef = catalog.find((p) => p.tag === chosen);
  const chosenTheme = chosenDef?.themes?.find((t) => t.tag === doc.build.witchPatronTheme);
  const witchLevel = classFeatureLevel(doc, "witch");
  const alignmentWarning = patronAlignmentWarning(doc, refData);

  const patrons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog
      .filter((p) => !q || patronSearchText(p).includes(q))
      .sort((a, b) => {
        const sa = a.tag === chosen ? 0 : 1;
        const sb = b.tag === chosen ? 0 : 1;
        if (sa !== sb) return sa - sb;
        const ca = a.category ?? "";
        const cb = b.category ?? "";
        return ca !== cb ? ca.localeCompare(cb) : a.name.localeCompare(b.name);
      });
  }, [catalog, query, chosen]);

  if (!isWitch) return null;

  // With a patron chosen, only its row (and its spell list) stays in view.
  const showAll = !chosenDef || browsing;
  const rows = showAll ? patrons : [chosenDef];
  function closeBrowse() {
    setBrowsing(false);
    setQuery("");
  }

  return (
    <div className="subsection patron-picker">
      <div
        className="subsection-header"
        onClick={toggleCollapsed}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") toggleCollapsed();
        }}
        aria-expanded={!collapsed}
      >
        <h3>
          Patron
          {chosenDef ? (
            <span className="hint">
              {" "}
              · {chosenDef.name}
              {chosenTheme ? ` (${chosenTheme.name})` : ""}
            </span>
          ) : null}
        </h3>
        <Caret open={!collapsed} />
      </div>
      {!collapsed && (
        <>
          <p className="hint patron-picker-hint">Pick one patron. You get it at 1st level.</p>
          <Explainer title="How patrons work" className="patron-picker-explainer">
            <p>
              A basic patron adds one spell to your familiar's known spells at witch level 2 and
              every two levels after, up to 18th. Choosing another patron replaces your pick, and
              choosing your current one clears it. Nothing here is enforced.
            </p>
            <p>
              A patron tagged Unique is a template rather than a spell list: it grants a named hex
              at 1st level, comes with a drawback, and limits you to a few themes. Pick one of those
              themes and you get its spells, with the patron's own spells swapped in at a level or
              two. The hex is added to your hexes without using a pick. You can track the drawback
              on the Play tab.
            </p>
          </Explainer>
          {showAll && chosenDef ? (
            <ChoiceBrowseHead title="Change patron" closeLabel="Done" onClose={closeBrowse} />
          ) : null}
          {showAll ? (
            <input
              className="search"
              type="text"
              placeholder="Search patrons…"
              aria-label="Search patrons"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : null}
          <div className={showAll ? "scroll" : undefined}>
            {rows.map((p) => {
              const isSel = p.tag === chosen;
              return (
                <div key={p.tag} className={`pick-row${isSel ? " is-selected" : ""}`}>
                  <div className="pmain">
                    <div className="pname">
                      {p.name}
                      {p.category === "unique" ? (
                        <span
                          className="tag-mystery"
                          title="A template over a theme rather than a spell list of its own"
                        >
                          {CATEGORY_LABEL.unique}
                        </span>
                      ) : null}
                    </div>
                    {!isSel && (
                      <div className="preq">
                        <span className="desc-text">{patronRowSummary(p)}</span>
                      </div>
                    )}
                    {isSel && (
                      <div className="mystery-preview">
                        {p.themeInfo ? (
                          <>
                            <div className="mystery-class-skills">
                              <span className="hint">Grants Hex</span>
                              <p>{p.themeInfo.grantedHex}</p>
                            </div>
                            <div className="mystery-class-skills">
                              <span className="hint">Drawback</span>
                              <p>{p.drawback?.summary ?? p.themeInfo.drawback}</p>
                              {alignmentWarning && (
                                <p className="hint warn-over">{alignmentWarning}</p>
                              )}
                              {p.drawback?.requiresOriginalAlignment && (
                                <label className="field">
                                  <span>Alignment at your first witch level</span>
                                  <select
                                    value={doc.build.witchPatronOriginalAlignment ?? ""}
                                    onChange={(e) => {
                                      const value = e.target.value;
                                      update((d) => setWitchPatronOriginalAlignment(d, value));
                                    }}
                                  >
                                    <option value="">Choose your original alignment</option>
                                    {Object.entries(ALIGNMENT_LABELS).map(([code, label]) => (
                                      <option key={code} value={code}>
                                        {label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                            </div>
                            <div className="mystery-class-skills">
                              <span className="hint">Patron Theme</span>
                              {p.themes && p.themes.length > 0 ? (
                                <div className="chips" role="group" aria-label="Patron theme">
                                  {p.themes.map((t) => {
                                    const on = t.tag === chosenTheme?.tag;
                                    return (
                                      <button
                                        key={t.tag}
                                        type="button"
                                        className="chip"
                                        aria-pressed={on}
                                        onClick={() =>
                                          update((d) => setWitchPatronTheme(d, on ? null : t.tag))
                                        }
                                      >
                                        {t.name}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p>{p.themeInfo.availableThemes.join(", ")}</p>
                              )}
                            </div>
                            {chosenTheme ? (
                              <PatronSpellList
                                refData={refData}
                                patronTag={p.tag}
                                themeTag={chosenTheme.tag}
                                witchLevel={witchLevel}
                                patronLevels={new Set(p.themeInfo.spellChanges.map((c) => c.level))}
                              />
                            ) : p.themeInfo.spellChanges.length > 0 ? (
                              <div className="mystery-class-skills">
                                <span className="hint">
                                  Spell Changes (pick a theme to see your full list)
                                </span>
                                <ul className="mystery-bonus-spells">
                                  {p.themeInfo.spellChanges.map((c) => (
                                    <li key={c.level}>
                                      <span className="cf-level">Lv {c.level}</span>{" "}
                                      <span className="cf-name">{c.text}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </>
                        ) : !p.displayOnly ? (
                          <PatronSpellList
                            refData={refData}
                            patronTag={p.tag}
                            witchLevel={witchLevel}
                          />
                        ) : p.description ? (
                          <FeatureDescription html={p.description} />
                        ) : null}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`pick-btn ${isSel ? "remove" : "add"}`}
                    aria-pressed={isSel}
                    aria-label={isSel ? `Clear ${p.name} as patron` : `Choose ${p.name} as patron`}
                    onClick={() => {
                      update((d) => setWitchPatron(d, isSel ? null : p.tag));
                      if (!isSel) closeBrowse();
                    }}
                  >
                    {isSel ? "Chosen" : "Choose"}
                  </button>
                </div>
              );
            })}
            {rows.length === 0 ? <div className="empty">No patrons match.</div> : null}
          </div>
          {!showAll ? (
            <div className="class-add-row">
              <button type="button" className="btn-ghost" onClick={() => setBrowsing(true)}>
                Change patron
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
