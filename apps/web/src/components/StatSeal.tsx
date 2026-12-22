import { Fragment, useId, useState } from "react";

import type { ConditionalTotal, ModifierComponent, SituationalNote } from "@pf1/schema";

import { signed } from "../model/names.js";
import { useFlashKey } from "../hooks/useFlashKey.js";
import { ruleReferenceHref, RULE_TITLES, type RuleTopic } from "../model/referenceLinks.js";
import { Provenance, type ProvenanceCopy } from "./Provenance.js";
import { Caret } from "./Caret.js";
import { SituationalNotes } from "./SituationalNotes.js";

/** The situational totals under a stat's headline number: "+12 fear", "19 traps". */
export function ConditionalTotals({
  conditionals,
  unsigned,
}: {
  conditionals: readonly ConditionalTotal[];
  /** Print bare totals, for a target number rather than a modifier. */
  unsigned?: boolean;
}) {
  return (
    <div className="seal-conditionals">
      {conditionals.map((c) => (
        <span key={c.categories.join("/")}>
          <b className="num">{unsigned ? c.total : signed(c.total)}</b>{" "}
          {c.labels.map((label, index) => (
            <Fragment key={label}>
              {index ? (
                <>
                  /<wbr />
                </>
              ) : null}
              {label}
            </Fragment>
          ))}
        </span>
      ))}
    </div>
  );
}

/**
 * A gilded stat "seal" — the big tabular total for one derived value. When given
 * provenance `components`, it expands to reveal the modifier breakdown. The seal +
 * reveal is the design's signature element.
 *
 * Pass `className` to append extra classes to the `.seal` element (e.g.
 * `"seal--compact"` for de-emphasised secondary stats).
 *
 * Two "living sheet" cues layer on top of the static seal. Without them,
 * recompute is invisible: toggling a condition changes AC but nothing *shows*
 * it changed.
 *
 * 1. **Recompute shimmer** — whenever `value` changes after mount, a brief
 *    gold wash plays once and fades. Tracked via a ref against the previous
 *    `value`; `resetKey` (pass `doc.id`) lets the caller resync that ref
 *    silently on a character switch instead of flashing every seal at once.
 * 2. **Baseline tint** — when `baseline` is given and differs from the
 *    seal's current numeric total, the numeral tints sage (higher) or
 *    oxblood (lower) with a small corner arrow. `numericValue` supplies that
 *    numeric total when `value` itself is a formatted string (an attack
 *    sequence like "+11/+6") rather than a bare number — never parsed out of
 *    the string. Every stat this is wired to is higher-is-better.
 */
export function StatSeal({
  label,
  value,
  foot,
  conditionals,
  unsignedConditionals,
  components,
  provTitle,
  className,
  resetKey,
  baseline,
  numericValue,
  copy,
  situationalNotes,
  rule,
  ariaLabel,
}: {
  label: string;
  value: string | number;
  foot?: string;
  /**
   * Situational totals shown under the value — a save that is higher against
   * a category of effects than it is in general. Rendered rather than folded
   * into `value`, since the headline number stays the one you roll by default.
   */
  conditionals?: ConditionalTotal[];
  /**
   * Print conditional totals bare rather than sign-prefixed — for a stat
   * that is a target number, not a modifier (AC's "19 traps", vs. a save's
   * "+12 fear").
   */
  unsignedConditionals?: boolean;
  components?: ModifierComponent[];
  provTitle?: string;
  className?: string;
  /** Roll formula offered from the expanded breakdown's header; omit for stats that aren't rolled. */
  copy?: ProvenanceCopy;
  /** Identity key (e.g. `doc.id`) — changing it resyncs the shimmer tracker without flashing. */
  resetKey?: string | number;
  /** Unconditioned baseline total for this stat (see `model/baseline.ts`); omit to skip the tint. */
  baseline?: number;
  /** Raw numeric total to compare against `baseline`, for string-valued seals (attack sequences). */
  numericValue?: number;
  /** Hand-apply reminders from active sources that modify this stat. */
  situationalNotes?: SituationalNote[];
  /** The rules page behind this stat, linked from the expanded breakdown. */
  rule?: RuleTopic;
  /**
   * Names the expand button when the visible label repeats across a list
   * (two weapons both reading "Attack"). The visible label and value must stay
   * in this name for speech control.
   */
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const expandable = components != null && components.length > 0;
  const sealClass = className ? `seal ${className}` : "seal";

  const flashKey = useFlashKey(value, resetKey);

  const current = numericValue ?? (typeof value === "number" ? value : undefined);
  const tinted = baseline !== undefined && current !== undefined && current !== baseline;
  const tint = tinted ? (current! > baseline! ? "higher" : "lower") : undefined;

  const inner = (
    <>
      {expandable ? (
        <span className="caret">
          <Caret open={open} />
        </span>
      ) : null}
      {tint ? (
        <span className="seal-tint-marker" data-tint={tint} aria-hidden="true">
          {tint === "higher" ? "▲" : "▼"}
        </span>
      ) : null}
      <div className="seal-label">{label}</div>
      <div className="seal-value num" data-tint={tint}>
        {value}
      </div>
      {foot ? <div className="seal-foot">{foot}</div> : null}
      {conditionals && conditionals.length > 0 ? (
        <ConditionalTotals conditionals={conditionals} unsigned={unsignedConditionals} />
      ) : null}
      {flashKey > 0 ? <span key={flashKey} className="seal-flash" aria-hidden="true" /> : null}
    </>
  );

  if (!expandable && !situationalNotes?.length) {
    return <div className={sealClass}>{inner}</div>;
  }

  return (
    <div className="seal-cell">
      {expandable ? (
        <button
          type="button"
          className={sealClass}
          data-expandable="true"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          {inner}
        </button>
      ) : (
        <div className={sealClass}>{inner}</div>
      )}
      {situationalNotes?.length ? (
        <SituationalNotes notes={situationalNotes} label={label} />
      ) : null}
      {expandable && open ? (
        <div id={panelId}>
          <Provenance
            title={provTitle ?? `${label} breakdown`}
            components={components}
            copy={copy}
            rule={rule ? { href: ruleReferenceHref(rule), subject: RULE_TITLES[rule] } : undefined}
          />
        </div>
      ) : null}
    </div>
  );
}
