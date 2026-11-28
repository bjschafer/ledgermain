import type { CharacterDoc, RefData } from "@pf1/schema";
import {
  activeVersatilePerformanceGrant,
  PERFORM_TYPES,
  performTypeOf,
  unlockedVersatilePerformances,
  VERSATILE_PERFORMANCE_GRANTS,
} from "@pf1/engine";

import { ordinal, skillName } from "../../model/names.js";
import {
  setVersatilePerformancePick,
  versatilePerformanceOptions,
} from "../../model/versatilePerformance.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import { Caret } from "../Caret.js";

type Updater = (fn: (doc: CharacterDoc) => CharacterDoc) => void;

interface VersatilePerformancePickerProps {
  doc: CharacterDoc;
  refData: RefData;
  update: Updater;
}

/** "Bluff and Sense Motive" for a Perform instance, or "" if its label names no type. */
function associatedSkills(instanceId: string): string {
  const type = performTypeOf(instanceId);
  return type ? PERFORM_TYPES[type].skills.map((s) => skillName(s)).join(" and ") : "";
}

/**
 * Versatile Performance picks for a bard or skald: one Perform skill per
 * unlocked tier, chosen from the character's own Perform instances. Hidden
 * until a class has the feature at its current level.
 */
export function VersatilePerformancePicker({
  doc,
  refData,
  update,
}: VersatilePerformancePickerProps) {
  const [collapsed, toggleCollapsed] = useCollapsed("subsection:Versatile Performance", false);

  const grants = VERSATILE_PERFORMANCE_GRANTS.flatMap((g) => {
    const grant = activeVersatilePerformanceGrant(doc, refData, g.classTag);
    return grant ? [grant] : [];
  });
  if (grants.length === 0) return null;

  return (
    <div className="subsection weapon-training-picker">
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
        <h3>Versatile Performance</h3>
        <Caret open={!collapsed} />
      </div>
      {!collapsed &&
        grants.map((grant) => {
          const options = versatilePerformanceOptions(doc, grant);
          const picks = doc.build.versatilePerformance?.[grant.classTag] ?? [];
          const unlocked = unlockedVersatilePerformances(doc, grant);
          return (
            <div key={grant.classTag}>
              <p className="hint weapon-training-picker-hint">
                Each pick uses that Perform skill's total in place of its two associated skills when
                it's higher. Add a Perform skill under Skills (e.g. "sing" or "oratory") to pick it
                here.
              </p>
              {Array.from({ length: unlocked }, (_, index) => {
                const level = grant.unlockLevels[index]!;
                const chosen = picks[index] ?? "";
                const assoc = chosen ? associatedSkills(chosen) : "";
                return (
                  <div className="weapon-training-tier" key={index}>
                    <label>
                      <span className="hint">{ordinal(level)} level</span>
                      <select
                        className="weapon-training-select"
                        value={chosen}
                        aria-label={`Versatile Performance pick at ${ordinal(level)} level`}
                        onChange={(e) =>
                          update((d) =>
                            setVersatilePerformancePick(
                              d,
                              grant.classTag,
                              index,
                              e.target.value || null,
                            ),
                          )
                        }
                      >
                        <option value="">None chosen</option>
                        {options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {assoc ? <span className="hint"> {assoc}</span> : null}
                  </div>
                );
              })}
            </div>
          );
        })}
    </div>
  );
}
