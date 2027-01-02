import { Fragment, useState } from "react";

import { detailHref, isPlainClick, navigateHash, printHref } from "../hooks/useHashRoute.js";
import {
  casterLevelState,
  commitCasterLevelEdit,
  displayedCasterLevel,
  rememberedCasterLevel,
  startCasterLevelEdit,
} from "../model/casterLevel.js";
import {
  formatCastingTime,
  formatSpellComponents,
  formatSpellCoverage,
  formatSpellDamagePart,
  formatSpellDuration,
  formatSpellRange,
  formatSpellSave,
  spellDamageParts,
} from "../model/spellStats.js";
import { loadStoredFeats } from "../model/summonFeatMemory.js";
import { originState } from "../model/summonOrigin.js";
import { summonSpellHelper } from "../model/summonSpellLink.js";
import { capitalize, classLevels, joinDot, schoolName } from "../shared/format.js";
import type { SpellEntry } from "../shared/spellEntry.js";
import { Chip, Description, Row, Sources } from "./parts.js";
import { PrintLink } from "./PrintLink.js";

/** A spell's own text, then that of each spell it is written against. */
export function SpellText({ spell }: { spell: SpellEntry }) {
  return (
    <>
      <Description html={spell.description} />
      {spell.bases?.map((base) => (
        <section key={base.id} className="spell-basis">
          <h2>
            <a href={detailHref("spells", base.id)}>{base.name}</a>
          </h2>
          <Description html={base.description} />
        </section>
      ))}
    </>
  );
}

export function SpellView({
  spell,
  classNames,
  initialCasterLevel,
}: {
  spell: SpellEntry;
  classNames: Record<string, string>;
  /** From the URL's `cl`; a level kept across a print visit takes precedence. */
  initialCasterLevel?: number;
}) {
  const [clEdit, setClEdit] = useState(() =>
    startCasterLevelEdit(spell, rememberedCasterLevel(window.history.state) ?? initialCasterLevel),
  );
  const cl = displayedCasterLevel(clEdit);
  const helper = summonSpellHelper(spell.name, cl, loadStoredFeats());

  const damage = spellDamageParts(spell, cl);
  const castingTime = formatCastingTime(spell);
  const save = formatSpellSave(spell);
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
        {castingTime && <Chip>{castingTime}</Chip>}
        {formatSpellRange(spell, cl) && <Chip>{formatSpellRange(spell, cl)}</Chip>}
        {save && <Chip tone="save">{save}</Chip>}
        {damage.map((part) => (
          <Chip key={`${part.text}-${part.types.join()}`} tone="damage">
            {formatSpellDamagePart(part)}
          </Chip>
        ))}
      </div>

      <div className="spell-controls">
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
        <PrintLink
          href={printHref({ kind: "entry", collection: "spells", id: spell.id, cl })}
          keep={casterLevelState(cl)}
        />
      </div>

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
        <Row label="See also">
          {spell.related?.map((other, i) => (
            <Fragment key={other.id}>
              {i > 0 && " · "}
              <a href={detailHref("spells", other.id)}>{other.name}</a>
            </Fragment>
          ))}
        </Row>
      </div>

      <SpellText spell={spell} />
      <Sources sources={spell.sources} />
    </>
  );
}
