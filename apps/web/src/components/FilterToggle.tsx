import type { ReactNode } from "react";

/**
 * The filter bars' on/off control. State rides on `aria-pressed` and the
 * pressed style borrows the same gold fill as a selected `.chip`, so a row of
 * chips and its filters read as one control family instead of needing a
 * second glyph to explain itself.
 */
export function FilterToggle({
  pressed,
  onPressedChange,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="filter-toggle"
      aria-pressed={pressed}
      onClick={() => onPressedChange(!pressed)}
    >
      {children}
    </button>
  );
}
