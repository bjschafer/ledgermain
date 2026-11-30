import type { CharacterDoc, RefData } from "@pf1/schema";

import { CLASS_FEATURE_ADVANCEMENT, classByTag, classFeatureAdvancementTargets } from "@pf1/engine";
import { setClassFeatureAdvancement } from "../../model/doc.js";
import { ordinal } from "../../model/names.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import { Caret } from "../Caret.js";

type Updater = (fn: (doc: CharacterDoc) => CharacterDoc) => void;

interface AlignedClassPickerProps {
  doc: CharacterDoc;
  refData: RefData;
  update: Updater;
}

function levelList(levels: readonly number[]): string {
  return levels.map((l) => ordinal(l)).join(", ");
}

/**
 * The class a Mortal Talents or Aligned Class prestige class advances.
 * Renders nothing unless the build has one of those prestige classes.
 */
export function AlignedClassPicker({ doc, refData, update }: AlignedClassPickerProps) {
  const [collapsed, toggleCollapsed] = useCollapsed("subsection:AlignedClass", false);
  const entries = doc.identity.classes.flatMap((c) => {
    const advancement = CLASS_FEATURE_ADVANCEMENT[c.tag];
    return advancement ? [{ tag: c.tag, advancement }] : [];
  });
  if (entries.length === 0) return null;

  const className = (tag: string) => classByTag(refData, tag)?.name ?? tag;

  return (
    <div className="subsection casting-advancement-picker">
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
        <h3>Aligned Class</h3>
        <Caret open={!collapsed} />
      </div>
      {!collapsed && (
        <>
          <p className="hint">
            The chosen class gains every class feature of an extra level, spellcasting included. Hit
            Dice, base attack bonus, saves and skill ranks still come from the prestige class.
          </p>
          {entries.map(({ tag, advancement }) => {
            const options = classFeatureAdvancementTargets(doc, tag);
            const chosen = doc.build.classFeatureAdvancement?.[tag] ?? "";
            return (
              <div key={tag} className="casting-advancement-class">
                <div className="casting-advancement-class-name">{className(tag)}</div>
                <label className="feat-choice-label">
                  {advancement.option} ({levelList(advancement.levels)} level):
                  {options.length === 0 ? (
                    <span className="hint" style={{ marginLeft: 6 }}>
                      Add the class you had before {className(tag)} first.
                    </span>
                  ) : (
                    <select
                      className="feat-choice-select"
                      value={options.includes(chosen) ? chosen : ""}
                      onChange={(e) =>
                        update((d) => setClassFeatureAdvancement(d, tag, e.target.value || null))
                      }
                    >
                      <option value="">(none)</option>
                      {options.map((t) => (
                        <option key={t} value={t}>
                          {className(t)}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
