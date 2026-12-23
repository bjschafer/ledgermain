import { useState } from "react";

/**
 * Base props for {@link NumberField}. Every numeric control in the app renders
 * through this component so that builder fields, tracker fields, and the
 * class-level / ability-increase steppers all share one visual language: a
 * bordered pill with `−` / `+` buttons flanking an editable value.
 */
type BaseProps = {
  /** Inclusive lower bound; also disables the `−` button when reached. */
  min?: number;
  /** Inclusive upper bound; also disables the `+` button when reached. */
  max?: number;
  /** Increment applied by the `−` / `+` buttons and arrow keys (default 1). */
  step?: number;
  /** Input width in `ch` units (default 4). Ignored when a `className` width rule applies. */
  size?: number;
  /** Shown when the field is empty (only meaningful with `allowEmpty`). */
  placeholder?: string;
  /** Applied to the underlying `<input>` (e.g. `"num"` for the mono font). */
  className?: string;
  /** Names the input and both steppers ("Increase <label>" / "Decrease <label>"). */
  "aria-label": string;
  /** Render the `−` / `+` buttons (default `true`). Set `false` for tight or ∞-semantic fields. */
  stepper?: boolean;
  /** Disable the entire field. */
  disabled?: boolean;
  /**
   * Stretch the pill to fill its container, with the value flexing between the
   * `−` / `+` buttons. Use for prominent cells (e.g. ability scores) where a
   * shrink-wrapped pill would look lost.
   */
  block?: boolean;
  /**
   * Render the value as a non-editable label (no `<input>`) — the `−` / `+`
   * buttons remain the only way to change it. Used for counters that should
   * not be free-typed (e.g. class level).
   */
  readOnly?: boolean;
  /** Disable only the `+` button (e.g. a shared budget exhausted elsewhere). */
  plusDisabled?: boolean;
  /** Disable only the `−` button. */
  minusDisabled?: boolean;
  /**
   * Commit on every keystroke instead of on blur/Enter. Use for transient,
   * un-clamped local state (HP damage amount, stepper-only counters) where the
   * "clamp mid-edit" problem does not apply.
   */
  commitOnChange?: boolean;
  /**
   * Report the raw text on every keystroke, before it commits. Lets a caller
   * preview an uncommitted draft (the ability-score before/after block) while
   * blur/Enter still performs the only real change.
   */
  onDraft?: (raw: string) => void;
};

/** Variant whose value is always a concrete number (the common case). */
type RequiredProps = BaseProps & {
  value: number;
  onCommit: (n: number) => void;
  allowEmpty?: false;
};

/** Variant whose value may be empty/`undefined` (e.g. buff rounds = ∞). */
type OptionalProps = BaseProps & {
  value: number | undefined;
  onCommit: (n: number | undefined) => void;
  allowEmpty: true;
};

export type NumberFieldProps = RequiredProps | OptionalProps;

/**
 * A controlled numeric input rendered as a `− value +` stepper pill.
 *
 * Typing edits a local draft; it commits to the parent on blur or Enter (or on
 * every keystroke when `commitOnChange` is set). Whatever is typed is clamped to
 * `[min, max]` when the field is left, never mid-edit, where deleting a digit
 * would snap the value before the user can finish typing. The `−` / `+` buttons
 * and arrow keys commit immediately, clamped the same way.
 *
 * Empty or non-numeric text counts as 0 before clamping. When `allowEmpty` is
 * set, an empty field commits `undefined` instead (used for "infinite" buff
 * durations and fields that fall back to a default).
 *
 * The draft hides `value` until the field is left, so a `commitOnChange` field
 * can sit empty mid-retype. Leaving a field nobody typed in commits nothing: a
 * stored value outside the bounds (an imported HP roll) survives tabbing past.
 */
export function NumberField(props: NumberFieldProps) {
  const {
    value,
    min,
    max,
    step = 1,
    size = 4,
    placeholder,
    className,
    "aria-label": ariaLabel,
    stepper = true,
    disabled = false,
    plusDisabled = false,
    minusDisabled = false,
    commitOnChange = false,
    allowEmpty = false,
    readOnly = false,
    block = false,
    onDraft,
    onCommit,
  } = props as BaseProps & {
    value: number | undefined;
    onCommit: (n: number | undefined) => void;
    allowEmpty?: boolean;
  };

  const [draft, setDraft] = useState<string | null>(null);

  function commit(raw: string, bounded: boolean): void {
    if (allowEmpty && raw.trim() === "") {
      onCommit(undefined);
      return;
    }
    const typed = Number(raw);
    onCommit(bounded ? clamp(typed) : typed);
  }

  function clamp(n: number): number {
    let r = n;
    if (min != null) r = Math.max(min, r);
    if (max != null) r = Math.min(max, r);
    return r;
  }

  /** Apply `delta` to the committed value (used by buttons and arrow keys). */
  function bump(delta: number): void {
    const base = value == null ? (min ?? 0) : value;
    setDraft(null);
    onCommit(clamp(base + delta));
  }

  const display = readOnly ? (
    <span className={`stepper-val ${className ?? ""}`.trim()} aria-label={ariaLabel}>
      {value ?? "—"}
    </span>
  ) : (
    <input
      type="number"
      className={className}
      min={min}
      max={max}
      step={step}
      style={block ? undefined : { width: `${size}ch` }}
      value={draft ?? value ?? ""}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.value);
        onDraft?.(e.target.value);
        if (commitOnChange) commit(e.target.value, false);
      }}
      onBlur={(e) => {
        if (draft === null) return;
        setDraft(null);
        commit(e.target.value, true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          bump(step);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          bump(-step);
        }
      }}
    />
  );

  if (!stepper) return <>{display}</>;

  return (
    <span className={block ? "stepper stepper-block" : "stepper"}>
      <button
        type="button"
        aria-label={`Decrease ${ariaLabel}`}
        disabled={disabled || minusDisabled || (min != null && (value ?? min) <= min)}
        onClick={() => bump(-step)}
      >
        −
      </button>
      {display}
      <button
        type="button"
        aria-label={`Increase ${ariaLabel}`}
        disabled={disabled || plusDisabled || (max != null && (value ?? min ?? 0) >= max)}
        onClick={() => bump(step)}
      >
        +
      </button>
    </span>
  );
}
