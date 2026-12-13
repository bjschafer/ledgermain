import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import {
  FLEXIBLE_ABILITY_SUPPRESS_TARGET,
  noteCoverage,
  raceGrantsFlexibleAbility,
} from "@pf1/engine";
import { ABILITY_IDS } from "@pf1/schema";

import { sectionStep } from "../../model/buildSections.js";
import { setBonusLanguages, setFlexibleAbility, setRace } from "../../model/doc.js";
import {
  racialTraitChoice,
  racialTraitChoiceDescriptor,
  setRacialTraitChoice,
} from "../../model/featureChoices.js";
import {
  languageLabel,
  pickableLanguages,
  racialLanguages,
  raceBonusLanguagePolicy,
  suggestedBonusLanguageCount,
  suggestedRaceBonusLanguages,
} from "../../model/languages.js";
import { ABILITY_ABBR } from "../../model/names.js";
import {
  availableRacialTraits,
  hasRacialTrait,
  racialTraitConflictReason,
  racialTraitConflicts,
  raceStandardTraitNotes,
  suppressedRaceTargets,
  toggleRacialTrait,
} from "../../model/racialTraits.js";
import { groupRacesByRarity, type Rarity } from "../../model/rarity.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import { Caret } from "../Caret.js";
import { ConfirmDialog } from "../ConfirmDialog.js";
import { HomebrewBadge } from "../HomebrewBadge.js";
import { LeafIcon } from "../icons.js";
import { RulesNote } from "../RulesNote.js";
import { ChoiceSelect } from "./ClassFeaturesList.js";
import { ChoiceBrowseHead, ChoiceSummary } from "./ChoiceSummary.js";
import { HomebrewRaceEditor } from "./HomebrewRaceEditor.js";
import { Panel } from "./Panel.js";
import { SearchMiss } from "./SearchMiss.js";
import type { BuilderProps } from "./types.js";
import { VendoredRacialTraitPicker } from "./VendoredRacialTraitPicker.js";

/**
 * One collapsible rarity tier in the race picker. Rendered per group (a stable
 * set of four), so `useCollapsed` inside a list is fine. Exotic defaults
 * collapsed to declutter the picker; an active search force-opens every tier
 * (via `forceOpen`) so a collapsed section never hides a match.
 */
function RaceGroupSection({
  category,
  label,
  count,
  forceOpen,
  children,
}: {
  category: Rarity;
  label: string;
  count: number;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const [collapsed, toggle] = useCollapsed(`race-rarity:${category}`, category === "exotic");
  const open = forceOpen || !collapsed;
  return (
    <div className="race-group">
      <div
        className="race-group-header"
        onClick={forceOpen ? undefined : toggle}
        role="button"
        tabIndex={forceOpen ? -1 : 0}
        aria-expanded={open}
        onKeyDown={(e) => {
          if (!forceOpen && (e.key === "Enter" || e.key === " ")) toggle();
        }}
      >
        <span className="section-label">{label}</span>
        <span className="race-group-count">{count}</span>
        {forceOpen ? null : <Caret open={open} />}
      </div>
      {open ? <div className="chips">{children}</div> : null}
    </div>
  );
}

export function RaceSection({ doc, sheet, refData, update }: BuilderProps) {
  const [pendingRaceId, setPendingRaceId] = useState<string | null>(null);
  const [langInput, setLangInput] = useState("");
  const [query, setQuery] = useState("");
  const [browsing, setBrowsing] = useState(false);

  // Alphabetical within each rarity tier; the tier sections (below) carry the
  // top-level ordering, and the selected race stays marked via aria-pressed
  // wherever it lands, so no selected-first sort is needed.
  const raceGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const entries = Object.entries(refData.races)
      .filter(([, race]) => !q || race.name.toLowerCase().includes(q))
      .sort((a, b) => a[1].name.localeCompare(b[1].name));
    return groupRacesByRarity(entries);
  }, [refData, query]);
  const hasMatches = raceGroups.some((g) => g.items.length > 0);
  const searchActive = query.trim().length > 0;
  const selected = refData.races[doc.identity.race];
  const showPicker = !selected || browsing;
  function closePicker() {
    setBrowsing(false);
    setQuery("");
  }
  const flexible = selected ? raceGrantsFlexibleAbility(selected) : false;
  const flexibleSuppressed = suppressedRaceTargets(doc, refData).has(
    FLEXIBLE_ABILITY_SUPPRESS_TARGET,
  );
  const racialTraits = availableRacialTraits(doc, refData);
  const traitConflicts = racialTraitConflicts(doc, refData);
  const standardTraitNotes = raceStandardTraitNotes(doc, refData);
  const pendingRace = pendingRaceId != null ? refData.races[pendingRaceId] : undefined;
  const racial = racialLanguages(doc, refData);
  const bonusLanguages = doc.build.bonusLanguages ?? [];
  const suggestedCount = suggestedBonusLanguageCount(doc, sheet.abilities.int.mod);
  const knownBonus = new Set(bonusLanguages.map((l) => l.trim().toLowerCase()));
  const raceBonusOptions = suggestedRaceBonusLanguages(doc, refData).filter(
    (entry) => !knownBonus.has(entry.name.toLowerCase()),
  );
  const bonusPolicy = raceBonusLanguagePolicy(doc, refData);
  const catalogOptions = pickableLanguages(doc, refData);

  function addLanguage(text?: string) {
    const trimmed = (text ?? langInput).trim();
    if (!trimmed) return;
    update((d) => setBonusLanguages(d, [...(d.build.bonusLanguages ?? []), trimmed]));
    setLangInput("");
  }

  function removeLanguage(index: number) {
    update((d) =>
      setBonusLanguages(
        d,
        (d.build.bonusLanguages ?? []).filter((_, i) => i !== index),
      ),
    );
  }

  // Shared by the rarity-grouped chip grid AND the homebrew management
  // list's "Select" buttons, so both paths go through the same "switching
  // race resets modifiers" confirmation (below) rather than one silently
  // bypassing it.
  function selectRace(id: string) {
    if (doc.identity.race && doc.identity.race !== id) {
      setPendingRaceId(id);
    } else if (doc.identity.race === id) {
      setPendingRaceId("");
    } else {
      update((d) => setRace(d, id));
      closePicker();
    }
  }

  return (
    <Panel
      title="Race"
      step={sectionStep("section-race")}
      icon={<LeafIcon />}
      storageKey="panel:Race"
    >
      {showPicker ? (
        <>
          {selected ? (
            <ChoiceBrowseHead title="Change race" onClose={closePicker}>
              Switching resets racial modifiers and alternate racial traits.
            </ChoiceBrowseHead>
          ) : null}
          <input
            className="search"
            type="text"
            placeholder="Search races…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {raceGroups.map((group) => (
            <RaceGroupSection
              key={group.category}
              category={group.category}
              label={group.label}
              count={group.items.length}
              forceOpen={searchActive}
            >
              {group.items.map(([id, race]) => (
                <button
                  key={id}
                  type="button"
                  className="chip"
                  aria-pressed={doc.identity.race === id}
                  onClick={() => selectRace(id)}
                >
                  {race.name}
                  <HomebrewBadge id={id} interactive={false} />
                </button>
              ))}
            </RaceGroupSection>
          ))}
          {!hasMatches ? (
            searchActive ? (
              <SearchMiss query={query.trim()} picker="races" />
            ) : (
              <div className="empty">No races match.</div>
            )
          ) : null}
        </>
      ) : (
        <ChoiceSummary actionLabel="Change race" onAction={() => setBrowsing(true)}>
          <span className="choice-summary-name">{selected.name}</span>{" "}
          <HomebrewBadge id={doc.identity.race} />
          <span className="hint">
            {" "}
            · size {selected.size} · speed {selected.speeds.land ?? 30} ft.
          </span>
        </ChoiceSummary>
      )}
      {pendingRaceId != null && (
        <ConfirmDialog
          title={pendingRaceId ? "Switch race?" : "Clear race?"}
          message={
            pendingRaceId
              ? `Switch race to ${pendingRace?.name ?? pendingRaceId}? This resets racial modifiers.`
              : "Clear race? This removes racial modifiers."
          }
          onConfirm={() => {
            update((d) => setRace(d, pendingRaceId));
            setPendingRaceId(null);
            closePicker();
          }}
          onCancel={() => setPendingRaceId(null)}
        />
      )}
      {selected ? (
        <p className="hint" style={{ marginTop: 12 }}>
          Racial ability and skill bonuses flow into the sheet automatically.
        </p>
      ) : (
        <p className="hint" style={{ marginTop: 12 }}>
          Choose a race to apply its racial modifiers.
        </p>
      )}
      {standardTraitNotes
        .filter(
          (note) =>
            note.retiredBy ||
            !selected ||
            noteCoverage({ catalog: "race", raceName: selected.name }, note) !== "full",
        )
        .map((note, i) => (
          <RulesNote key={i} text={note.text} retiredBy={note.retiredBy} />
        ))}
      {flexible && (
        <div style={{ marginTop: 12 }}>
          <p className="hint">
            +2 to an ability of your choice
            {flexibleSuppressed ? (
              <span
                className="soft"
                style={{ marginLeft: 6 }}
                title="An active alternate racial trait replaces this bonus with a fixed ability change instead."
              >
                ⚠ retired by an active alternate racial trait
              </span>
            ) : null}
          </p>
          <div className="chips" style={{ marginTop: 6 }}>
            {ABILITY_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className="chip"
                disabled={flexibleSuppressed}
                aria-pressed={doc.identity.flexibleAbility === id}
                onClick={() =>
                  update((d) =>
                    setFlexibleAbility(d, doc.identity.flexibleAbility === id ? null : id),
                  )
                }
              >
                {ABILITY_ABBR[id]}
              </button>
            ))}
          </div>
        </div>
      )}
      {racialTraits.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p className="hint">
            Alternate racial traits · swap a standard trait for an alternate. Each standard trait
            can only be traded once, so an alternate that wants one you've already traded can't be
            added.
          </p>
          <div style={{ marginTop: 6 }}>
            {racialTraits.map((tr) => {
              const isSel = hasRacialTrait(doc, tr.id);
              const conflicts = traitConflicts.get(tr.id);
              const reason = conflicts ? racialTraitConflictReason(conflicts) : null;
              const choiceDescriptor = racialTraitChoiceDescriptor(tr.id);
              return (
                <div key={tr.id} className={`pick-row${isSel ? " is-selected" : ""}`}>
                  <div className="pmain">
                    <div className="pname">
                      {tr.name}
                      <span className="tag-bloodline" title={`Replaces ${tr.replaces.join(", ")}`}>
                        replaces {tr.replaces.join(", ")}
                      </span>
                      {reason ? (
                        <span className="soft" title={reason}>
                          {isSel ? "⚠ conflict" : "⚠ unavailable"}
                        </span>
                      ) : null}
                    </div>
                    <div className="preq">
                      <span className="desc-text">{tr.summary}</span>
                    </div>
                    {reason ? <div className="preq">{reason}</div> : null}
                    {isSel
                      ? tr.contextNotes?.map((note, i) => <RulesNote key={i} text={note.text} />)
                      : null}
                    {isSel && choiceDescriptor ? (
                      <ChoiceSelect
                        label={choiceDescriptor.label}
                        owner={tr.name}
                        options={choiceDescriptor.options}
                        value={racialTraitChoice(doc, tr.id) ?? ""}
                        onChange={(optionId) =>
                          update((d) => setRacialTraitChoice(d, tr.id, optionId))
                        }
                      />
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className={`pick-btn ${isSel ? "remove" : "add"}`}
                    disabled={!isSel && reason != null}
                    title={!isSel && reason != null ? reason : undefined}
                    onClick={() => update((d) => toggleRacialTrait(d, tr.id))}
                  >
                    {isSel ? "Remove" : "Add"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <VendoredRacialTraitPicker doc={doc} refData={refData} update={update} />
      </div>
      <div style={{ marginTop: 12 }}>
        <p className="hint">Racial languages (automatic)</p>
        <div className="chips" style={{ marginTop: 6 }}>
          {racial.length > 0 ? (
            racial.map((id) => (
              <span key={id} className="chip display-only" title={languageLabel(id)}>
                {languageLabel(id)}
              </span>
            ))
          ) : (
            <p className="hint">Choose a race to see its languages.</p>
          )}
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <p className="hint">
          Bonus languages
          {suggestedCount > 0
            ? ` · suggested ${suggestedCount} (Int bonus + Linguistics ranks)`
            : ""}
        </p>
        <div className="chips" style={{ marginTop: 6 }}>
          {bonusLanguages.length === 0 ? <span className="hint">None chosen yet.</span> : null}
          {bonusLanguages.map((lang, i) => (
            <button
              key={`${lang}-${i}`}
              type="button"
              className="chip"
              aria-pressed="true"
              title="Click to remove"
              onClick={() => removeLanguage(i)}
            >
              {lang} ×
            </button>
          ))}
        </div>
        {raceBonusOptions.length > 0 ? (
          <>
            <p className="hint lang-suggested-label">
              {selected ? `${selected.name} can also pick` : "Bonus-language options"}
            </p>
            <div className="chips" style={{ marginTop: 6 }}>
              {raceBonusOptions.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="chip chip-suggested"
                  title={entry.spokenBy}
                  onClick={() => addLanguage(entry.name)}
                >
                  + {entry.name}
                </button>
              ))}
            </div>
          </>
        ) : bonusPolicy === "any" && selected ? (
          <p className="hint">
            {selected.name} may pick any language, except secret ones such as Druidic.
          </p>
        ) : null}
        <div className="lang-add-row">
          <input
            type="text"
            list="language-catalog-options"
            placeholder="Add a language…"
            value={langInput}
            onChange={(e) => setLangInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLanguage();
              }
            }}
          />
          <datalist id="language-catalog-options">
            {catalogOptions.map((entry) => (
              <option key={entry.id} value={entry.name}>
                {entry.name}
              </option>
            ))}
          </datalist>
          <button
            type="button"
            className="btn-ghost"
            disabled={!langInput.trim()}
            onClick={() => addLanguage()}
          >
            + Add
          </button>
        </div>
      </div>
      <HomebrewRaceEditor
        doc={doc}
        sheet={sheet}
        refData={refData}
        update={update}
        selectRace={selectRace}
      />
    </Panel>
  );
}
