import type { CharacterDoc } from "@pf1/schema";

import { isPinned, togglePin, type PinTarget } from "../../model/pins.js";
import type { BuilderProps } from "../builder/types.js";

/** The quiet Pin/Unpin text button every pinnable row carries. */
export function PinButton({
  pinned,
  name,
  onToggle,
}: {
  pinned: boolean;
  name: string;
  onToggle: () => void;
}) {
  const verb = pinned ? "Unpin" : "Pin";
  return (
    <button
      type="button"
      className="pin-btn"
      aria-pressed={pinned}
      aria-label={`${verb} ${name}`}
      title={pinned ? "Remove from the Pinned strip" : "Keep at the top of Play"}
      onClick={onToggle}
    >
      {verb}
    </button>
  );
}

/** {@link PinButton} wired to a character's `build.pins`. */
export function PinToggle({
  doc,
  update,
  target,
  name,
}: {
  doc: CharacterDoc;
  update: BuilderProps["update"];
  target: PinTarget;
  name: string;
}) {
  return (
    <PinButton
      pinned={isPinned(doc, target)}
      name={name}
      onToggle={() => update((d) => togglePin(d, target, name))}
    />
  );
}
