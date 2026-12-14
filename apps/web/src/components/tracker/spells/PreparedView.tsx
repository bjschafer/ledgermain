/**
 * The prepared-caster loadout loop (wizard, cleric, druid, ...): fill each
 * level's slots from the spellbook/list ahead of the day (Prepare), expend
 * them at the table (Cast), recover on rest.
 */

import { useEffect, useState, type ReactNode } from "react";

import { resetSpiritMagicSlots, restPreparedSpells } from "../../../model/preparedSpells.js";
import type { CasterModel } from "../../../model/spellcasting.js";
import { newDaySummary } from "../../../model/rest.js";
import { showToast } from "../../../state/toast.js";
import { Panel } from "../../builder/Panel.js";
import type { BuilderProps } from "../../builder/types.js";
import { SparklesIcon } from "../../icons.js";
import { BonusSlotsPart, bonusJumps } from "./BonusSlots.js";
import type { CastEnv } from "./CastRows.js";
import { PreparedCast } from "./PreparedCast.js";
import { PreparedPrepare } from "./PreparedPrepare.js";
import {
  jumpToSpellSection,
  spellSectionId,
  SpellModeToggle,
  useSpellFilter,
  type PrepareTarget,
  type SpellMode,
} from "./SpellFilterBar.js";
import { usePreparedCaster } from "./usePreparedCaster.js";

/**
 * The daily prepared-caster loop. Cast is the compact in-play view (grouped
 * ready spells, search, level jumps); Prepare is the full loadout editor.
 * Which one is showing, and the search and filter, are component state only:
 * none of it writes to the character, so switching never spends or restores a
 * slot.
 */
export function PreparedView({
  doc,
  sheet,
  refData,
  update,
  undoLast,
  casterTag,
  model,
  classSwitcher,
}: BuilderProps & {
  casterTag: string;
  model: CasterModel;
  classSwitcher?: ReactNode;
}) {
  const caster = usePreparedCaster({ doc, sheet, refData, casterTag, model });
  const filter = useSpellFilter();
  const [mode, setMode] = useState<SpellMode>(caster.totalPrepared === 0 ? "prepare" : "cast");
  const [target, setTarget] = useState<PrepareTarget | null>(null);
  const [pendingJump, setPendingJump] = useState<string | null>(null);

  // The picker section only exists once Prepare has rendered, so the scroll
  // waits for the commit that shows it.
  useEffect(() => {
    if (mode !== "prepare" || !pendingJump) return;
    jumpToSpellSection(pendingJump);
    setPendingJump(null);
  }, [mode, pendingJump]);

  const switchMode = (next: SpellMode) => {
    setMode(next);
    if (next === "cast") setTarget(null);
  };
  const openPrepare = (to: PrepareTarget) => {
    setMode("prepare");
    setTarget(to);
    setPendingJump(
      spellSectionId("prepare", casterTag, to.part === "class" ? `L${to.level}` : to.part),
    );
  };

  // Cantrips are at will, never a slot owed: the same count the Build review gives.
  const openSlots = caster.slots.reduce((n, s) => {
    if (s.level === 0) return n;
    const used = (caster.rowsByLevel.get(s.level) ?? []).reduce((c, r) => c + r.cost, 0);
    return n + Math.max(0, s.total - used);
  }, 0);

  const env: CastEnv = {
    doc,
    refData,
    update,
    casterTag,
    casterLevel: caster.casterLevel,
    abilityMod: caster.abilityMod,
    pools: caster.pools,
    toggleArmed: caster.toggleArmed,
  };

  const bonus = (part: SpellMode) => (
    <BonusSlotsPart
      mode={part}
      env={env}
      caster={caster}
      filter={filter}
      casterTag={casterTag}
      target={target}
      onPrepare={(to) => openPrepare(to)}
    />
  );

  return (
    <Panel
      title="Spells"
      icon={<SparklesIcon />}
      storageKey="panel:Prepared"
      right={
        <button
          type="button"
          className="btn-ghost rest"
          disabled={!caster.anyExpended && !caster.anySpiritMagicUsed}
          title="Restore this class's spell slots only. The New day button at the top refreshes everything."
          onClick={() => {
            let next = restPreparedSpells(doc, caster.classTag);
            if (caster.isShaman) next = resetSpiritMagicSlots(next);
            update(() => next);
            showToast({
              message: newDaySummary(doc, next) || "Spells refreshed",
              action: undoLast ? { label: "Undo", onAction: undoLast } : undefined,
            });
          }}
        >
          Refresh slots
        </button>
      }
    >
      {classSwitcher}

      <SpellModeToggle
        mode={mode}
        onMode={switchMode}
        prepareBadge={openSlots > 0 ? `${openSlots} open` : undefined}
        prepareBadgeTitle={`${openSlots} slot${openSlots === 1 ? "" : "s"} still to prepare`}
      />

      {mode === "cast" ? (
        <PreparedCast
          env={env}
          model={model}
          caster={caster}
          filter={filter}
          onPrepare={(level) =>
            level === undefined ? switchMode("prepare") : openPrepare({ part: "class", level })
          }
          extra={bonus("cast")}
          extraJumps={filter.active ? [] : bonusJumps(doc, casterTag)}
        />
      ) : (
        <PreparedPrepare
          doc={doc}
          sheet={sheet}
          refData={refData}
          update={update}
          casterTag={casterTag}
          model={model}
          caster={caster}
          openLevel={target?.part === "class" ? target.level : undefined}
          extra={bonus("prepare")}
        />
      )}
    </Panel>
  );
}
