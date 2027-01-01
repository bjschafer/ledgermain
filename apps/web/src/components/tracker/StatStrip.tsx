import { useMemo, useState } from "react";

import { baselineSheet } from "../../model/baseline.js";
import { currentRound, resetRound } from "../../model/buffs.js";
import { effectiveHp, isHpLow } from "../../model/hp.js";
import { signed } from "../../model/names.js";
import { RotateIcon } from "../icons.js";
import type { BuilderProps } from "../builder/types.js";
import { runClock } from "./OngoingDamage.js";
import { HpDialog, StatBreakdownDialog, type StripStat } from "./StatDialog.js";

/**
 * Sticky compact stat strip — the "what's your AC" answer. Below the 940px
 * breakpoint (styles/base.css) `.sheet-col` stops being sticky and drops
 * below the entire tracker column, so AC/saves/init can be thousands of
 * pixels down the page. This strip surfaces the same numbers as `Sheet.tsx`'s
 * seals, pinned under the viewport top while the player scrolls the tracker.
 * Desktop (>940px) already has the sheet sticky alongside the tracker, so
 * this is hidden there via CSS (`display: none`) rather than a JS media-query
 * check, to avoid a resize-driven remount.
 *
 * Mirrors the sheet seals' baseline tint (model/baseline.ts): values that
 * differ from the unconditioned baseline tint sage (higher) / oxblood (lower),
 * so the strip agrees with the seals about which stats are currently altered.
 *
 * Each number is a button. In Play, HP opens the damage and healing controls so
 * a hit can be taken without leaving the spell list; everything else opens the
 * breakdown its seal on the sheet would.
 *
 * With `playing` it also carries the round clock: a tap advances it, which
 * runs the same `runClock` the Buffs panel's control does (ticking buff
 * durations, timed conditions and ongoing damage), so a table that tracks conditions and no
 * buffs never has to open Buffs to find the clock.
 */
interface StatStripProps extends BuilderProps {
  /** Play's strip: show the round clock, and take damage from HP. */
  playing?: boolean;
}

export function StatStrip({ playing, ...props }: StatStripProps) {
  const { doc, sheet, refData, update } = props;
  const [open, setOpen] = useState<StripStat | null>(null);
  // Mirrors the low-HP guard in Sheet.tsx:58-60 — effective HP (current minus
  // nonlethal) at or below 1/4 max, with the `hpMax > 0` guard so a
  // not-yet-built character doesn't show a false "low HP" state.
  const hpMax = sheet.hp.max;
  const hpEffective = effectiveHp(doc.live.hp);
  const hpLow = isHpLow(hpEffective, hpMax);

  const base = useMemo(() => baselineSheet(doc, refData), [doc, refData]);

  const tintOf = (current: number, baseline: number) =>
    current === baseline ? undefined : current > baseline ? "higher" : "lower";

  const items: Array<{
    stat: StripStat;
    label: string;
    value: string;
    low?: boolean;
    tint?: string;
  }> = [
    { stat: "hp", label: "HP", value: `${doc.live.hp.current}/${sheet.hp.max}`, low: hpLow },
    {
      stat: "ac",
      label: "AC",
      value: String(sheet.ac.normal),
      tint: tintOf(sheet.ac.normal, base.ac.normal),
    },
    {
      stat: "ac",
      label: "Touch",
      value: String(sheet.ac.touch),
      tint: tintOf(sheet.ac.touch, base.ac.touch),
    },
    {
      stat: "ac",
      label: "Flat",
      value: String(sheet.ac.flatFooted),
      tint: tintOf(sheet.ac.flatFooted, base.ac.flatFooted),
    },
    {
      stat: "fort",
      label: "Fort",
      value: signed(sheet.saves.fort.total),
      tint: tintOf(sheet.saves.fort.total, base.saves.fort.total),
    },
    {
      stat: "ref",
      label: "Ref",
      value: signed(sheet.saves.ref.total),
      tint: tintOf(sheet.saves.ref.total, base.saves.ref.total),
    },
    {
      stat: "will",
      label: "Will",
      value: signed(sheet.saves.will.total),
      tint: tintOf(sheet.saves.will.total, base.saves.will.total),
    },
    {
      stat: "init",
      label: "Init",
      value: signed(sheet.initiative.total),
      tint: tintOf(sheet.initiative.total, base.initiative.total),
    },
  ];

  const round = currentRound(doc);

  return (
    <div className="stat-strip" role="group" aria-label="Key stats">
      <div className="stat-strip-scroll">
        {items.map((item) => (
          <button
            type="button"
            className="stat-strip-item stat-strip-open"
            key={item.label}
            data-low={item.low}
            aria-haspopup="dialog"
            aria-label={`${item.label} ${item.value}. ${playing && item.stat === "hp" ? "Take damage or heal" : "Show breakdown"}`}
            onClick={() => setOpen(item.stat)}
          >
            <span className="stat-strip-label">{item.label}</span>
            <span className="stat-strip-value num" data-tint={item.tint}>
              {item.value}
            </span>
          </button>
        ))}
      </div>
      {open === "hp" && playing ? (
        <HpDialog {...props} onClose={() => setOpen(null)} />
      ) : open ? (
        <StatBreakdownDialog stat={open} sheet={sheet} onClose={() => setOpen(null)} />
      ) : null}
      {playing && (
        <div className="stat-strip-round">
          <button
            type="button"
            className="stat-strip-item round-advance"
            onClick={() => runClock(props, 1, () => setOpen("hp"))}
            aria-label={`Round ${round}. Advance to round ${round + 1}`}
          >
            <span className="stat-strip-label">
              Round <span aria-hidden="true">→</span>
            </span>
            <span className="stat-strip-value num">{round}</span>
          </button>
          {round > 1 && (
            <button
              type="button"
              className="round-reset"
              onClick={() => update(resetRound)}
              title="End combat (back to round 1)"
              aria-label="End combat: back to round 1"
            >
              <RotateIcon />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
