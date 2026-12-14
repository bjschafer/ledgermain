/**
 * Grouped prepared-spell rows for the Cast views. A group is a set of
 * interchangeable copies (see `model/spellRows.ts`): one row reads
 * `Cure Light Wounds 1/2 ready`, and its Cast and Recover act on the first
 * ready or spent copy. The count opens the individual copies, each with its
 * own Cast and Recover, for the rare time a specific copy matters.
 *
 * Every mutation here is the one the Prepare view uses (`setExpendedAt`), so a
 * cast logs and undoes exactly once however the row was reached.
 */
import { useState } from "react";

import type { DerivedResourcePool } from "@pf1/engine";
import type { CharacterDoc, RefData } from "@pf1/schema";

import { isPinned, togglePin } from "../../../model/pins.js";

import {
  freeMetamagicSpendMessage,
  spendFreeMetamagic,
  type FreeMetamagicPlan,
} from "../../../model/freeMetamagic.js";
import { metamagicEffectiveIncrease } from "../../../model/metamagic.js";
import { setExpendedAt } from "../../../model/preparedSpells.js";
import { spellKeyId, type SpellFamily, type SpellGroup } from "../../../model/spellRows.js";
import { showToast } from "../../../state/toast.js";
import type { BuilderProps } from "../../builder/types.js";
import { SpellDetail } from "../../SpellDetail.js";
import { PinButton } from "../PinToggle.js";
import {
  ApplyBuffButton,
  ConversionCastMenu,
  freeMetamagicCastTitle,
  FreeMetamagicOffers,
  metamagicNames,
  type PreparedRow,
} from "./rowControls.js";

/** What a Cast row needs beyond the group itself. */
export interface CastEnv {
  doc: CharacterDoc;
  refData: RefData;
  update: BuilderProps["update"];
  casterTag: string;
  casterLevel: number;
  abilityMod: number;
  pools: readonly DerivedResourcePool[];
  /** Arm or disarm a free-metamagic source for a spell; absent where nothing can be armed. */
  toggleArmed?: (spellKey: string, sourceId: string) => void;
}

/** Spend one copy: its slot, plus whatever free metamagic the row has engaged. */
function castCopy(
  d: CharacterDoc,
  env: CastEnv,
  index: number,
  plan: FreeMetamagicPlan,
): CharacterDoc {
  return spendFreeMetamagic(setExpendedAt(d, index, true), env.pools, plan);
}

function CastButton({
  group,
  env,
  index,
  plan,
  spokenName,
  label = "Cast",
  copy,
}: {
  group: SpellGroup<PreparedRow>;
  env: CastEnv;
  index: number;
  plan: FreeMetamagicPlan;
  /** The spell (and metamagic variant) this button casts, for its accessible name. */
  spokenName: string;
  label?: string;
  /** Set on an individual copy, which says which one in its accessible name. */
  copy?: number;
}) {
  return (
    <button
      type="button"
      className="pick-btn remove prep-cast"
      aria-label={copy === undefined ? `Cast ${spokenName}` : `Cast copy ${copy} of ${spokenName}`}
      title={freeMetamagicCastTitle(group.name, plan, undefined)}
      onClick={() => {
        const msg = freeMetamagicSpendMessage(plan);
        env.update((d) => castCopy(d, env, index, plan));
        if (msg) showToast({ message: msg });
      }}
    >
      {label}
    </button>
  );
}

/** Recover asks twice: a stray tap would hand back a slot the table already spent. */
function RecoverButton({
  env,
  index,
  spokenName,
  confirming,
  setConfirming,
  copy,
}: {
  env: CastEnv;
  index: number;
  /** The spell (and metamagic variant) this button recovers, for its accessible name. */
  spokenName: string;
  confirming: boolean;
  setConfirming: (confirming: boolean) => void;
  copy?: number;
}) {
  const target = copy === undefined ? spokenName : `copy ${copy} of ${spokenName}`;
  return (
    <button
      type="button"
      className={`pick-btn add prep-cast${confirming ? " prep-confirm" : ""}`}
      aria-label={confirming ? `Confirm recover ${target}` : `Recover ${target}`}
      onClick={() => {
        if (confirming) {
          env.update((d) => setExpendedAt(d, index, false));
          setConfirming(false);
        } else {
          setConfirming(true);
        }
      }}
      onBlur={() => setConfirming(false)}
    >
      {confirming ? "Confirm?" : "Recover"}
    </button>
  );
}

/** One group's row, with its copies when expanded. */
export function CastGroupRow({
  group,
  env,
  nested = false,
  headName,
  atWill = false,
}: {
  group: SpellGroup<PreparedRow>;
  env: CastEnv;
  /** A metamagic variant listed under its plain spell. */
  nested?: boolean;
  /** The plain spell a nested variant sits under. */
  headName?: string;
  atWill?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const first = group.rows[0]!;
  const spellData = env.refData.spells[first.spellId];
  const total = group.indices.length;
  const nextReady = group.ready[0];
  const nextSpent = group.spent[0];
  const spentOnly = nextReady === undefined;
  const plan = first.freePlan;
  const applied = first.metamagic;
  const effectiveLevel = first.baseLevel + metamagicEffectiveIncrease(applied);
  const mmNames = metamagicNames(applied);
  // A variant's own slot is the point of listing it apart from its plain spell.
  const label = nested ? mmNames : group.name;
  // The plain spell plus the variant that changes which slot it spends, so two
  // Cast buttons for one spell never share a name.
  const spokenName = nested ? `${group.name} (${mmNames})` : group.name;
  const canArm = env.toggleArmed !== undefined && applied.length > 0;

  return (
    <>
      <div
        className={`prep-row${spentOnly && !atWill ? " is-expended" : ""}${nested ? " prep-variant" : ""}`}
        role="group"
        aria-label={nested ? `${headName ?? group.name}, ${mmNames}` : group.name}
      >
        <div className="prep-row-main">
          <div className="prep-name-line">
            <span className="prep-name">{label}</span>
            {!atWill && (
              <PinButton
                pinned={isPinned(env.doc, { kind: "spell", variant: group.variant })}
                name={spokenName}
                onToggle={() =>
                  env.update((d) =>
                    togglePin(d, { kind: "spell", variant: group.variant }, spokenName),
                  )
                }
              />
            )}
            {total > 1 && !atWill && (
              <button
                type="button"
                className="prep-ready-count"
                aria-expanded={expanded}
                aria-label={`${group.name}: ${group.ready.length} of ${total} ready. ${expanded ? "Hide" : "Show"} copies`}
                onClick={() => setExpanded((v) => !v)}
              >
                {group.ready.length}/{total} ready{" "}
                <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
              </button>
            )}
            {spentOnly && !atWill && <span className="prep-spent-tag">cast</span>}
            {first.cost === 2 && <span className="prep-opposition-badge">costs 2 slots</span>}
            {applied.length > 0 && (
              <span className="prep-mm-badge" title="Metamagic applied">
                {nested ? `L${group.slotLevel} slot` : `${mmNames} · L${group.slotLevel} slot`}
              </span>
            )}
          </div>
          {spellData && (
            <SpellDetail
              spell={spellData}
              spellLevel={effectiveLevel}
              slotLevel={group.slotLevel}
              abilityMod={env.abilityMod}
              casterLevel={env.casterLevel}
              metamagic={applied}
            />
          )}
          {canArm && (
            <FreeMetamagicOffers
              plan={plan}
              onToggleFree={(sourceId) => env.toggleArmed!(spellKeyId(group.variant), sourceId)}
            />
          )}
        </div>
        <div className="prep-controls">
          {spellData && (
            <ApplyBuffButton
              spell={spellData}
              refData={env.refData}
              doc={env.doc}
              update={env.update}
              casterLevel={env.casterLevel}
              spends={!atWill && !spentOnly}
              onCast={(d) =>
                atWill || nextReady === undefined ? d : castCopy(d, env, nextReady, plan)
              }
            />
          )}
          {!atWill && nextReady !== undefined && (
            <ConversionCastMenu
              spellName={spokenName}
              doc={env.doc}
              refData={env.refData}
              update={env.update}
              casterTag={env.casterTag}
              index={nextReady}
              maxLevel={first.baseLevel}
            />
          )}
          {atWill ? (
            <span className="prep-atwill">at will</span>
          ) : nextReady !== undefined ? (
            <CastButton
              group={group}
              env={env}
              index={nextReady}
              plan={plan}
              spokenName={spokenName}
            />
          ) : (
            <RecoverButton
              env={env}
              index={nextSpent!}
              spokenName={spokenName}
              confirming={confirming === nextSpent}
              setConfirming={(c) => setConfirming(c ? nextSpent! : null)}
            />
          )}
        </div>
      </div>
      {expanded && total > 1 && (
        <ol className="prep-copies" aria-label={`${group.name} copies`}>
          {group.rows.map((row, i) => {
            const spent = row.expended;
            return (
              <li key={row.index} className={`prep-copy${spent ? " is-expended" : ""}`}>
                <span className="prep-copy-label">
                  Copy {i + 1} · {spent ? "cast" : "ready"}
                </span>
                {spent ? (
                  <RecoverButton
                    env={env}
                    index={row.index}
                    spokenName={spokenName}
                    confirming={confirming === row.index}
                    setConfirming={(c) => setConfirming(c ? row.index : null)}
                    copy={i + 1}
                  />
                ) : (
                  <CastButton
                    group={group}
                    env={env}
                    index={row.index}
                    plan={plan}
                    spokenName={spokenName}
                    copy={i + 1}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

/** A spell with its metamagic variants nested beneath it. */
export function CastFamilyRows({
  families,
  env,
  atWill = false,
}: {
  families: readonly SpellFamily<PreparedRow>[];
  env: CastEnv;
  atWill?: boolean;
}) {
  return (
    <div className="prep-rows">
      {families.map((f) => (
        <div key={`${f.head.key}@${f.head.slotLevel}`} className="prep-rows">
          <CastGroupRow group={f.head} env={env} atWill={atWill} />
          {f.variants.length > 0 && (
            <div className="prep-variants">
              {f.variants.map((v) => (
                <CastGroupRow
                  key={`${v.key}@${v.slotLevel}`}
                  group={v}
                  env={env}
                  nested
                  headName={f.head.name}
                  atWill={atWill}
                />
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
