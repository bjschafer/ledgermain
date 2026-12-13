import type { Spell } from "@pf1/schema";
import { useState } from "react";

import { detailHref, isPlainClick, navigateHash } from "../hooks/useHashRoute.js";
import {
  commitCasterLevelEdit,
  displayedCasterLevel,
  startCasterLevelEdit,
} from "../model/casterLevel.js";
import {
  formatCastingTime,
  formatSpellCoverage,
  formatSpellComponents,
  formatSpellDuration,
  formatSpellRange,
  spellDamageParts,
} from "../model/spellStats.js";
import { loadStoredFeats } from "../model/summonFeatMemory.js";
import { originState } from "../model/summonOrigin.js";
import { summonSpellHelper } from "../model/summonSpellLink.js";
import { classLevels, joinDot, schoolName } from "../shared/format.js";
import { Chip, Description, Row, Sources } from "./parts.js";

const SAVE_LABEL: Record<string, string> = { fort: "Fortitude", ref: "Reflex", will: "Will" };

/** The save line, preferring the vendored prose ("Reflex half") over the bare type. */
function saveText(spell: Spell): string | null {
  for (const action of spell.actions) {
    const save = action.save;
    if (!save) continue;
    if (save.description?.trim()) return save.description.trim();
    if (save.type) return SAVE_LABEL[save.type] ?? save.type;
  }
  return null;
}

/** `"yes (harmless)"` -> `"Yes (harmless)"` — matches the printed stat block's capitalization. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function SpellView({
  spell,
  classNames,
}: {
  spell: Spell;
  classNames: Record<string, string>;
}) {
  const [clEdit, setClEdit] = useState(() => startCasterLevelEdit(spell));
  const cl = displayedCasterLevel(clEdit);
  const helper = summonSpellHelper(spell.name, cl, loadStoredFeats());

  const damage = spellDamageParts(spell, cl);
  const save = saveText(spell);
  const levels = classLevels(spell.learnedAt.class, classNames);

  return (
    <>
      <p className="detail-sub">
        {joinDot([
          schoolName(spell.school),
          `Level ${spell.level}`,
          spell.descriptors.length > 0 ? spell.descriptors.join(", ") : null,
        ])}
      </p>

      <div className="stat-strip">
        {formatCastingTime(spell) && <Chip>{formatCastingTime(spell)}</Chip>}
        {formatSpellRange(spell, cl) && <Chip>{formatSpellRange(spell, cl)}</Chip>}
        {save && <Chip tone="save">{save}</Chip>}
        {damage.map((part) => (
          <Chip key={`${part.text}-${part.types.join()}`} tone="damage">
            {part.count && part.count > 1 ? `${part.text} ×${part.count}` : part.text}
            {part.types.length > 0 ? ` ${part.types.join("/")}` : ""}
          </Chip>
        ))}
      </div>

      <label className="cl-input">
        CL
        <input
          type="number"
          min={1}
          max={40}
          value={clEdit.draft}
          onChange={(e) => setClEdit((edit) => ({ ...edit, draft: e.target.value }))}
          onBlur={() => setClEdit(commitCasterLevelEdit)}
          onKeyDown={(e) => {
            if (e.key === "Enter") setClEdit(commitCasterLevelEdit);
          }}
        />
        <span className="cl-hint">caster level: rescales range, duration, and damage</span>
      </label>

      {helper && (
        <p className="spell-summon-row">
          <a
            className="summon-level-link spell-summon-link"
            href={helper.href}
            onClick={(event) => {
              // Carry this spell page so the helper's back link returns here.
              if (!isPlainClick(event)) return;
              event.preventDefault();
              navigateHash(
                helper.href,
                originState({ href: detailHref("spells", spell.id), name: spell.name }),
              );
            }}
          >
            Open the {helper.label} helper
          </a>
        </p>
      )}

      <div className="rows">
        <Row label="Components">{formatSpellComponents(spell)}</Row>
        <Row label="Duration">{formatSpellDuration(spell, cl)}</Row>
        {formatSpellCoverage(spell).map(({ label, text }) => (
          <Row key={label} label={label}>
            {text}
          </Row>
        ))}
        <Row label="Spell Resistance">{spell.sr ? capitalize(spell.sr) : null}</Row>
        <Row label="Class levels">{levels.length > 0 ? levels.join(", ") : null}</Row>
      </div>

      <Description html={spell.description} />
      <Sources sources={spell.sources} />
    </>
  );
}
