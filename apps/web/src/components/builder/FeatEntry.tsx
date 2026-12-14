import { useMemo, useState } from "react";

import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import { featNameSlug, resolveFeatEffect } from "@pf1/engine";

import { combatStyleFeatSlugs } from "../../model/ranger.js";
import { addFeatInstance, removeFeatInstance, setFeatSlotPin } from "../../model/doc.js";
import { assignFeatsToSlots, featEligibleForSlot, slotTypeBadge } from "../../model/featSlots.js";
import {
  dependentStatus,
  featDependents,
  type FeatDependents,
} from "../../model/featDependents.js";
import {
  chosenFeatCountExcludingGranted,
  expectedFeatCount,
  featChoiceDescriptor,
  featChoiceOptions,
  featContextNotes,
  featInstanceDisplayName,
  featInstances,
  featPreviewHints,
  grantedFeats,
  setExtraFeatChoice,
  setFeatChoice,
} from "../../model/feats.js";
import {
  buildPrereqContext,
  evaluatePrereqs,
  prereqVerdicts,
  unqualifiedSelectedFeats,
  type PrereqResult,
} from "../../model/prereqs.js";
import { isRepeatableFeat } from "../../model/repeatableFeats.js";
import { HomebrewBadge } from "../HomebrewBadge.js";
import { DeltaList, DeltaToggle, useDeltaPreview, type DeltaPreview } from "./DeltaList.js";
import { InfoTip } from "../InfoTip.js";
import { ReferenceEntryLink } from "../ReferenceEntryLink.js";
import { RulesNote } from "../RulesNote.js";
import { featReferenceHref } from "../../model/referenceLinks.js";
import { FeatureDescription } from "./ClassFeaturesList.js";

type Feat = RefData["feats"][string];
type FeatChoiceOption = ReturnType<typeof featChoiceOptions>[number];
type SlotGroup = ReturnType<typeof assignFeatsToSlots>["groups"][number];

/** Picker placeholder text per choice type — "Choose a {type}..." reads oddly for a few. */
const CHOICE_PLACEHOLDER: Readonly<Record<string, string>> = {
  energy: "Choose an energy...",
  options: "Choose an option...",
  craft: "Choose a Craft skill...",
  perform: "Choose a Perform skill...",
  profession: "Choose a Profession skill...",
};

/**
 * The shared derived state a feat surface needs to render its rows: prereq
 * results, the taken/granted sets, slot-budget assignment, and the player-choice
 * option lists. Both the builder panel (`FeatsSection`) and the full-screen
 * `FeatManager` compute this once via `useFeatRenderContext` and hand it to
 * `FeatEntry`, so a single rendering path backs both surfaces.
 */
export interface FeatRenderContext {
  selected: Set<string>;
  prereqMap: Map<string, PrereqResult>;
  unqualified: Set<string>;
  /** Direct dependents per feat id — the "Leads to" disclosure's one-hop map. */
  dependents: FeatDependents;
  granted: ReturnType<typeof grantedFeats>;
  grantedIds: Set<string>;
  styleSlugs: ReadonlySet<string>;
  instancesByFeatId: Map<string, ReturnType<typeof featInstances>>;
  openRestrictedGroups: SlotGroup[];
  restrictedSlotGroups: SlotGroup[];
  /** Every slot group, generic included — the full option list for the pin picker. */
  allSlotGroups: SlotGroup[];
  unassignedFeatNames: string[];
  skillOptions: FeatChoiceOption[];
  weaponOptions: FeatChoiceOption[];
  schoolOptions: FeatChoiceOption[];
  energyOptions: FeatChoiceOption[];
  chosen: number;
  expected: number;
  /** The surface's one open Δ preview, shared by every row. */
  delta: DeltaPreview;
}

export function useFeatRenderContext(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
): FeatRenderContext {
  const selected = useMemo(() => new Set(doc.build.feats), [doc.build.feats]);

  // Feats granted outright by class features (Scribe Scroll, Eschew
  // Materials): shown read-only, never budgeted, and counted as owned for
  // prerequisite checks.
  const granted = useMemo(() => grantedFeats(doc, refData), [doc, refData]);
  const grantedIds = useMemo(() => new Set(granted.map((g) => g.featId)), [granted]);

  // The chosen ranger combat style's feat tree (empty for non-rangers / no
  // style): these feats can be taken with prereqs waived, and are badged so the
  // tree is identifiable even when the character already meets the prereqs.
  const styleSlugs = useMemo(() => combatStyleFeatSlugs(doc), [doc]);

  // Every taken feat instance (primary + `build.extraFeats`), grouped by feat
  // id — a repeatable feat taken more than once renders one row per instance.
  const instancesByFeatId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof featInstances>>();
    for (const inst of featInstances(doc)) {
      const arr = map.get(inst.featId);
      if (arr) arr.push(inst);
      else map.set(inst.featId, [inst]);
    }
    return map;
  }, [doc]);

  const ctx = useMemo(() => buildPrereqContext(doc, sheet, refData), [doc, sheet, refData]);

  // The catalog is already loaded, so the reverse graph costs one pass and no
  // fetch; keyed by prerequisite feat id for the taken rows' "Leads to".
  const dependents = useMemo(() => featDependents(refData), [refData]);

  const prereqMap = useMemo(() => {
    const map = new Map<string, PrereqResult>();
    for (const feat of Object.values(refData.feats)) {
      map.set(feat.id, evaluatePrereqs(feat, ctx));
    }
    return map;
  }, [refData.feats, ctx]);

  // Already-taken feats whose structured prereqs no longer hold — typically a
  // required feat was later removed. Never auto-removed; flagged so the player
  // notices instead of silently keeping the feat's effects.
  const unqualified = useMemo(
    () => new Set(unqualifiedSelectedFeats(doc.build.feats, ctx)),
    [doc.build.feats, ctx],
  );

  // Typed feat-slot budget: decomposes the feat count into restricted buckets
  // and greedily assigns chosen feats to them, so the UI can flag unfilled
  // restricted slots and feats that fit no remaining slot. Soft warning only —
  // never blocks a pick.
  const slotAssignment = useMemo(() => assignFeatsToSlots(doc, refData), [doc, refData]);
  const restrictedSlotGroups = useMemo(
    () => slotAssignment.groups.filter((g) => g.type.kind !== "generic"),
    [slotAssignment],
  );
  const unassignedFeatNames = useMemo(
    () =>
      slotAssignment.unassignedFeatIds
        .map((id) => refData.feats[id]?.name)
        .filter((n): n is string => !!n),
    [slotAssignment, refData],
  );
  const openRestrictedGroups = useMemo(
    () => restrictedSlotGroups.filter((g) => g.filledFeatIds.length < g.total),
    [restrictedSlotGroups],
  );
  const allSlotGroups = slotAssignment.groups;

  const skillOptions = useMemo(
    () => featChoiceOptions("skill", refData, doc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.build.skillRanks, refData],
  );
  const weaponOptions = useMemo(
    () => featChoiceOptions("weapon", refData, doc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.build.weapons, refData],
  );
  const schoolOptions = useMemo(() => featChoiceOptions("school", refData), [refData]);
  const energyOptions = useMemo(() => featChoiceOptions("energy", refData), [refData]);

  const chosen = chosenFeatCountExcludingGranted(doc, refData);
  const expected = expectedFeatCount(doc, refData);
  const delta = useDeltaPreview(doc, sheet, refData);

  return {
    selected,
    prereqMap,
    unqualified,
    dependents,
    granted,
    grantedIds,
    styleSlugs,
    instancesByFeatId,
    openRestrictedGroups,
    restrictedSlotGroups,
    allSlotGroups,
    unassignedFeatNames,
    skillOptions,
    weaponOptions,
    schoolOptions,
    energyOptions,
    chosen,
    expected,
    delta,
  };
}

/**
 * A feat's live prerequisite readout: one line per structured check (✓ met,
 * ✗ failed) and a quiet `Check:` line for prose the engine can't verify. The
 * prefix carries the verdict in text, so it survives without color or a
 * tooltip. Renders nothing when there is neither. Shared by `FeatEntry` and
 * every other surface that evaluates the same prereqs (the tracker's Martial
 * Flexibility picker, the prestige-class and wild-talent pickers).
 */
export function PrereqChecklist({
  res,
  prefix,
}: {
  res: Pick<PrereqResult, "checks" | "softText">;
  /** Optional lead-in for surfaces where the readout isn't self-explanatory. */
  prefix?: string;
}) {
  const verdicts = prereqVerdicts(res);
  if (verdicts.length === 0) return null;
  return (
    <div className="preq">
      {prefix ? <span className="hint">{prefix}</span> : null}
      {verdicts.map((v, i) => (
        <span key={i} className={`ck-${v.kind}${v.kind === "manual" ? " desc-text" : ""}`}>
          <span className="ck-mark">{v.mark}</span> {v.text}
        </span>
      ))}
    </div>
  );
}

/**
 * A taken feat's direct dependents, collapsed behind "Leads to (n)". Each row
 * states what the current build already satisfies (owned, granted, waived, or
 * the first failing check) and opens that feat's own checklist in place. There
 * is no Add button: the normal catalog remains the only purchase path. The list
 * is one hop deep; a dependent's own dependents appear once it is taken.
 */
function FeatLeadsTo({ feat, fx }: { feat: Feat; fx: FeatRenderContext }) {
  const [open, setOpen] = useState(false);
  const dependents = fx.dependents.get(feat.id);
  if (!dependents || dependents.length === 0) return null;

  return (
    <details className="feat-leads-to" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Leads to ({dependents.length})</summary>
      {open ? (
        <ul className="feat-leads-to-list">
          {dependents.map((dependent) => {
            const res = fx.prereqMap.get(dependent.id);
            const owned = fx.selected.has(dependent.id);
            const granted = !owned && fx.grantedIds.has(dependent.id);
            const status = dependentStatus(res, owned, granted);
            return (
              <li key={dependent.id}>
                <details className="feat-leads-to-item">
                  <summary>
                    <span className="feat-leads-to-name">{dependent.name}</span>
                    {dependent.kind === "anyOf" ? (
                      <span className="feat-leads-to-anyof">needs this or another feat</span>
                    ) : null}
                    <span className={`feat-leads-to-status is-${status.kind}`}>{status.text}</span>
                  </summary>
                  {res ? <PrereqChecklist res={res} /> : null}
                </details>
              </li>
            );
          })}
        </ul>
      ) : null}
    </details>
  );
}

/**
 * The slot groups a taken feat instance could be pinned to: every group with
 * open-or-occupied room (`total > 0`) that the feat is eligible for,
 * including "generic" (a player may want to explicitly reserve a base slot
 * rather than a restricted one). Returns an empty list for a feat with no
 * restricted-group option at all, so the caller can skip rendering the picker
 * entirely rather than showing a select whose only choice is "Auto".
 */
function pinnableGroupsFor(feat: Feat, allGroups: SlotGroup[]): SlotGroup[] {
  return allGroups.filter((g) => g.total > 0 && featEligibleForSlot(feat, g.type));
}

/**
 * Compact "which slot is this?" picker for a taken feat instance — lets the
 * player pin an instance to a specific class feat-slot group
 * (`build.featSlotAssignments`) instead of trusting `assignFeatsToSlots`'s
 * best-effort greedy guess. Only rendered when at least one non-generic
 * option exists (see `pinnableGroupsFor`'s caller), so a character with only
 * the plain per-level feat budget never sees it.
 */
function FeatSlotPinPicker({
  instanceId,
  pinned,
  options,
  update,
}: {
  instanceId: string;
  pinned: string | undefined;
  options: SlotGroup[];
  update: (fn: (doc: CharacterDoc) => CharacterDoc) => void;
}) {
  return (
    <div className="feat-choice">
      <label className="feat-choice-label">
        Slot:
        <select
          className="feat-choice-select"
          value={pinned ?? ""}
          onChange={(e) => update((d) => setFeatSlotPin(d, instanceId, e.target.value || null))}
        >
          <option value="">Auto</option>
          {options.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/**
 * One feat row (or, for a taken repeatable feat, its instance group). The whole
 * per-feat rendering lives here so the builder panel and the full-screen manager
 * share exactly one code path — see `FeatRenderContext`.
 */
export function FeatEntry({
  feat,
  fx,
  doc,
  refData,
  update,
  surface,
}: {
  feat: Feat;
  fx: FeatRenderContext;
  doc: CharacterDoc;
  refData: RefData;
  update: (fn: (doc: CharacterDoc) => CharacterDoc) => void;
  /** A taken feat renders in more than one list; its Δ must open in only one. */
  surface: "catalog" | "chosen" | "panel";
}) {
  const isSel = fx.selected.has(feat.id);
  const res = fx.prereqMap.get(feat.id)!;
  const blocked = res.blocked && !isSel;
  const repeatable = isRepeatableFeat(feat.name);
  const { delta } = fx;
  const removing = isSel && !repeatable;
  const previewKey = `feat:${surface}:${feat.id}:${removing ? "remove" : "add"}`;
  const previewOpen = delta.key === previewKey;
  const togglePreview = () =>
    delta.toggle(
      previewKey,
      (d) => (removing ? removeFeatInstance(d, feat.id) : addFeatInstance(d, feat.id)),
      featPreviewHints(feat, res, doc, removing),
    );
  // Already taken, but a structured prereq (usually a required feat) no longer
  // holds. Distinct from `blocked`, which only ever applies to not-yet-taken
  // feats.
  const isUnqualified = isSel && fx.unqualified.has(feat.id);
  const inStyle = fx.styleSlugs.has(featNameSlug(feat.name));
  // machine-extracted feats get the same hollow "M" badge that extracted-tier
  // archetype effects use.
  const extractedEffect = resolveFeatEffect(featNameSlug(feat.name))?.source === "extracted";
  // Other open restricted slots (combat, wizard bonus, bloodline, monk list…)
  // this feat could fill — combat style gets its own dedicated badge below.
  const eligibleOpenGroups = fx.openRestrictedGroups.filter(
    (g) => g.type.kind !== "combatStyle" && featEligibleForSlot(feat, g.type),
  );
  const choiceDesc = isSel ? featChoiceDescriptor(feat.name) : null;
  const choiceOpts =
    choiceDesc?.type === "skill"
      ? fx.skillOptions
      : choiceDesc?.type === "weapon"
        ? fx.weaponOptions
        : choiceDesc?.type === "school"
          ? fx.schoolOptions
          : choiceDesc?.type === "energy"
            ? fx.energyOptions
            : choiceDesc?.type === "options"
              ? (choiceDesc.options ?? []).map((o) => ({ id: o.id, name: o.label }))
              : [];

  // A taken feat that could fill more than the plain per-level budget gets a
  // pin picker so the player can record which specific class slot it fills
  // (see `FeatSlotPinPicker`) — hidden entirely when the only eligible group
  // is "generic", since pinning there has nothing to disambiguate.
  const pinOptions = isSel ? pinnableGroupsFor(feat, fx.allSlotGroups) : [];
  const showPinPicker = pinOptions.some((g) => g.type.kind !== "generic");

  const prereqBlock = <PrereqChecklist res={res} />;

  const description = feat.description;
  const instances = isSel ? (fx.instancesByFeatId.get(feat.id) ?? []) : [];

  // a RAW-repeatable feat that's already taken renders one row PER instance
  // (its own choice picker + its own remove), plus a trailing "take again"
  // row.
  if (isSel && repeatable) {
    // Same non-empty choice picked on two instances is legal to store but has
    // no additional RAW effect — flag it as a soft warning rather than blocking.
    const choiceCounts = new Map<string, number>();
    for (const inst of instances) {
      if (inst.choiceId) {
        choiceCounts.set(inst.choiceId, (choiceCounts.get(inst.choiceId) ?? 0) + 1);
      }
    }
    return (
      <div className="feat-instance-group">
        {instances.map((inst, idx) => {
          const dupChoice = !!inst.choiceId && (choiceCounts.get(inst.choiceId) ?? 0) > 1;
          return (
            <div
              key={inst.instanceId}
              className={`pick-row is-selected${idx === 0 && isUnqualified ? " is-unqualified" : ""}`}
            >
              <div className="pmain">
                <div className="pname">
                  {featInstanceDisplayName(feat, inst.choiceId, doc, refData)}
                  {idx === 0 ? <HomebrewBadge id={feat.id} /> : null}
                  {instances.length > 1 ? (
                    <span className="hint" style={{ marginLeft: 6 }}>
                      #{idx + 1}
                    </span>
                  ) : null}
                  {dupChoice ? (
                    <InfoTip
                      className="unqualified-badge"
                      content="Another instance already has this exact choice. RAW, this instance has no additional effect"
                    >
                      ⚠ duplicate choice
                    </InfoTip>
                  ) : null}
                  {idx === 0 && isUnqualified ? (
                    <InfoTip
                      className="unqualified-badge"
                      content="A prerequisite (usually another feat) was removed. This feat is kept, but no longer qualifies. Verify manually or remove it."
                    >
                      ⚠ no longer qualifies
                    </InfoTip>
                  ) : null}
                  {idx === 0 && inStyle ? (
                    <InfoTip
                      className="style-badge"
                      content={
                        res.bypassed
                          ? "Ranger combat style: you may take this feat even though its prerequisites are unmet"
                          : "In your ranger combat style's feat tree"
                      }
                    >
                      combat style{res.bypassed ? " · prereqs waived" : ""}
                    </InfoTip>
                  ) : null}
                  {idx === 0 && extractedEffect ? (
                    <InfoTip
                      className="badge-modeled badge-modeled--extracted"
                      content="Carries a machine-extracted numeric effect, not yet hand-verified"
                    >
                      M
                    </InfoTip>
                  ) : null}
                </div>
                {choiceDesc && choiceOpts.length > 0 && (
                  <div className="feat-choice">
                    <label className="feat-choice-label">
                      {choiceDesc.label}:
                      <select
                        className="feat-choice-select"
                        value={inst.choiceId ?? ""}
                        onChange={(e) => {
                          const choiceId = e.target.value || null;
                          update((d) =>
                            inst.isExtra
                              ? setExtraFeatChoice(d, inst.instanceId, choiceId)
                              : setFeatChoice(d, feat.id, choiceId),
                          );
                        }}
                      >
                        <option value="">
                          {CHOICE_PLACEHOLDER[choiceDesc.type] ?? `Choose a ${choiceDesc.type}...`}
                        </option>
                        {choiceOpts.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {choiceDesc?.type === "weapon" && choiceOpts.length === 0 && (
                  <div className="feat-choice">
                    <span className="hint" style={{ fontSize: "0.6875rem" }}>
                      Add a weapon with a type (in the Weapons section) to enable this picker.
                    </span>
                  </div>
                )}
                {showPinPicker && (
                  <FeatSlotPinPicker
                    instanceId={inst.instanceId}
                    pinned={doc.build.featSlotAssignments?.[inst.instanceId]}
                    options={pinOptions}
                    update={update}
                  />
                )}
                {idx === 0 ? prereqBlock : null}
                {idx === 0 ? <FeatLeadsTo feat={feat} fx={fx} /> : null}
                {idx === 0 &&
                  featContextNotes(feat.name).map((n, i) => <RulesNote key={i} text={n.text} />)}
                {idx === 0 && description ? <FeatureDescription html={description} /> : null}
              </div>
              <button
                type="button"
                className="pick-btn drop"
                aria-label={`Remove ${feat.name}`}
                onClick={() =>
                  update((d) =>
                    removeFeatInstance(d, feat.id, inst.isExtra ? inst.instanceId : undefined),
                  )
                }
              >
                Remove
              </button>
            </div>
          );
        })}
        <div className="pick-row feat-take-again-row">
          <div className="pmain">
            <span className="hint">Take {feat.name} again?</span>
            {previewOpen && delta.preview ? <DeltaList preview={delta.preview} /> : null}
          </div>
          <DeltaToggle
            open={previewOpen}
            onToggle={togglePreview}
            label={`Preview another ${feat.name}`}
          />
          <button
            type="button"
            className="pick-btn add"
            aria-label={`Take ${feat.name} again`}
            onClick={() => {
              delta.close();
              update((d) => addFeatInstance(d, feat.id));
            }}
          >
            + Take again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`pick-row${isSel ? " is-selected" : ""}${blocked ? " is-blocked" : ""}${isUnqualified ? " is-unqualified" : ""}`}
    >
      <div className="pmain">
        <div className="pname">
          {isSel
            ? featInstanceDisplayName(feat, doc.build.featChoices?.[feat.id], doc, refData)
            : feat.name}
          <HomebrewBadge id={feat.id} />
          {isUnqualified ? (
            <InfoTip
              className="unqualified-badge"
              content="A prerequisite (usually another feat) was removed. This feat is kept, but no longer qualifies. Verify manually or remove it."
            >
              ⚠ no longer qualifies
            </InfoTip>
          ) : null}
          {inStyle ? (
            <InfoTip
              className="style-badge"
              content={
                res.bypassed
                  ? "Ranger combat style: you may take this feat even though its prerequisites are unmet"
                  : "In your ranger combat style's feat tree"
              }
            >
              combat style{res.bypassed ? " · prereqs waived" : ""}
            </InfoTip>
          ) : null}
          {!isSel &&
            eligibleOpenGroups.map((g) => (
              <InfoTip
                key={g.key}
                className="style-badge"
                content={`Fills your open ${g.label} slot (${g.total - g.filledFeatIds.length} open)`}
              >
                {slotTypeBadge(g.type)} slot
              </InfoTip>
            ))}
          {extractedEffect ? (
            <InfoTip
              className="badge-modeled badge-modeled--extracted"
              content="Carries a machine-extracted numeric effect, not yet hand-verified"
            >
              M
            </InfoTip>
          ) : null}
        </div>
        {/* Inline choice picker for feats that require a selection */}
        {choiceDesc && choiceOpts.length > 0 && (
          <div className="feat-choice">
            <label className="feat-choice-label">
              {choiceDesc.label}:
              <select
                className="feat-choice-select"
                value={doc.build.featChoices?.[feat.id] ?? ""}
                onChange={(e) => update((d) => setFeatChoice(d, feat.id, e.target.value || null))}
              >
                <option value="">
                  {CHOICE_PLACEHOLDER[choiceDesc.type] ?? `Choose a ${choiceDesc.type}...`}
                </option>
                {choiceOpts.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {choiceDesc?.type === "weapon" && choiceOpts.length === 0 && (
          <div className="feat-choice">
            <span className="hint" style={{ fontSize: "0.6875rem" }}>
              Add a weapon with a type (in the Weapons section) to enable this picker.
            </span>
          </div>
        )}
        {showPinPicker && (
          <FeatSlotPinPicker
            instanceId={feat.id}
            pinned={doc.build.featSlotAssignments?.[feat.id]}
            options={pinOptions}
            update={update}
          />
        )}
        {prereqBlock}
        {isSel ? <FeatLeadsTo feat={feat} fx={fx} /> : null}
        {isSel ? (
          <div className="feat-ref-link">
            <ReferenceEntryLink href={featReferenceHref(refData, feat.id)} subject={feat.name} />
          </div>
        ) : null}
        {previewOpen && delta.preview ? <DeltaList preview={delta.preview} /> : null}
        {featContextNotes(feat.name).map((n, i) => (
          <RulesNote key={i} text={n.text} />
        ))}
        {description ? <FeatureDescription html={description} /> : null}
      </div>
      <DeltaToggle
        open={previewOpen}
        onToggle={togglePreview}
        label={isSel ? `Preview removing ${feat.name}` : `Preview adding ${feat.name}`}
      />
      <button
        type="button"
        className={`pick-btn ${isSel ? "remove" : "add"}`}
        disabled={blocked}
        title={blocked ? "Prerequisites not met" : undefined}
        // Every row's button reads "Add"/"Remove", so the accessible name has
        // to carry the feat; `title` doesn't stand in for it, and on the
        // disabled variant it isn't announced at all.
        aria-label={
          blocked
            ? `${feat.name}: prerequisites not met`
            : `${isSel ? "Remove" : "Add"} ${feat.name}`
        }
        onClick={() => {
          delta.close();
          update((d) => (isSel ? removeFeatInstance(d, feat.id) : addFeatInstance(d, feat.id)));
        }}
      >
        {isSel ? "Remove" : blocked ? "Locked" : "Add"}
      </button>
    </div>
  );
}
