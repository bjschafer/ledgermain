/**
 * One entry as a printed card: the same facts and prose the detail page shows,
 * without its controls. The card is the paper sheet itself (see `.print-paper`
 * in `styles.css`), so a multi-entry plan would print one card per page.
 */

import type { ConditionDef } from "@pf1/engine";
import type {
  ArmorRef,
  Feat,
  Item,
  Monster,
  MonsterTemplate,
  RuleEntry,
  WeaponRef,
} from "@pf1/schema";

import type { AnyEntry } from "../data/loader.js";
import { applyAdjustments } from "../model/adjust/apply.js";
import { summonWorksheet } from "../model/adjust/summon.js";
import { worksheetAdjustments } from "../model/adjust/worksheet.js";
import { defaultCasterLevel } from "../model/casterLevel.js";
import { sliceRuleHtml, type PrintRef } from "../model/printPlan.js";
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
import {
  activeSummonAltLists,
  romanLevel,
  SUMMON_ALT_LISTS,
  SUMMON_COUNTS,
  SUMMON_LISTS,
  SUMMON_SPELL_LABEL,
} from "../model/summonLists.js";
import { readStoredWorksheet } from "../model/track.js";
import type { ClassOptionEntry } from "../shared/classOptions.js";
import { capitalize, classLevels, joinDot, schoolName } from "../shared/format.js";
import type { RefIndex } from "../shared/indexCodec.js";
import type { SpellEntry } from "../shared/spellEntry.js";
import { ClassOptionView } from "./ClassOptionView.js";
import { ConditionView } from "./ConditionView.js";
import { FeatView } from "./FeatView.js";
import { ArmorView, ItemView, WeaponView } from "./GearView.js";
import { MonsterTemplateView, MonsterView } from "./MonsterView.js";
import { Description, Sources } from "./parts.js";
import { RuleContents, resolveRuleLinks } from "./RuleView.js";
import { SpellText } from "./SpellView.js";

interface CardMeta {
  title: string;
  sub?: string;
  /** What the card assumes: a caster level, a summoning spell. */
  assume?: string;
}

function CardShell({ meta, children }: { meta: CardMeta; children: React.ReactNode }) {
  return (
    <article className="print-card print-paper">
      <header className="print-card-head">
        <h1 className="print-card-title">{meta.title}</h1>
        {meta.sub && <p className="print-card-sub">{meta.sub}</p>}
        {meta.assume && <p className="print-card-assume">{meta.assume}</p>}
      </header>
      {children}
      <footer className="print-card-foot">
        Game content under the{" "}
        <a href="OGL.txt" target="_blank" rel="noreferrer">
          Open Game License
        </a>{" "}
        and Paizo&apos;s Community Use Policy.
      </footer>
    </article>
  );
}

/** The name the browser's own print header shows; a section prints under its own title. */
export function printCardTitle(ref: PrintRef, entry: AnyEntry): string {
  if (ref.kind === "entry" && ref.collection === "rules" && ref.section) {
    const rule = entry as RuleEntry;
    const section = rule.sections.find((s) => s.id === ref.section);
    if (section) return section.title;
  }
  return entry.name;
}

export function PrintCard({
  printRef: ref,
  entry,
  index,
  names,
}: {
  printRef: PrintRef;
  entry: AnyEntry;
  index: RefIndex;
  names: Map<string, string>;
}) {
  if (ref.kind === "summon") {
    return ref.creature ? (
      <SummonCard printRef={ref} creature={ref.creature} monster={entry as Monster} />
    ) : (
      <SummonRosterCard printRef={ref} />
    );
  }

  switch (ref.collection) {
    case "spells":
      return <SpellCard spell={entry as SpellEntry} cl={ref.cl} classNames={index.classNames} />;
    case "feats":
      return (
        <CardShell meta={{ title: (entry as Feat).name, sub: "Feat" }}>
          <FeatView feat={entry as Feat} index={index} dependents={false} />
        </CardShell>
      );
    case "weapons":
      return (
        <CardShell meta={{ title: (entry as WeaponRef).name, sub: "Weapon" }}>
          <WeaponView weapon={entry as WeaponRef} />
        </CardShell>
      );
    case "armors":
      return (
        <CardShell meta={{ title: (entry as ArmorRef).name, sub: "Armor" }}>
          <ArmorView armor={entry as ArmorRef} />
        </CardShell>
      );
    case "items":
      return (
        <CardShell meta={{ title: (entry as Item).name, sub: "Item" }}>
          <ItemView item={entry as Item} />
        </CardShell>
      );
    case "conditions":
      return (
        <CardShell meta={{ title: (entry as ConditionDef).name, sub: "Condition" }}>
          <ConditionView condition={entry as ConditionDef} ladders={index.ladders} names={names} />
        </CardShell>
      );
    case "monsters":
      return <MonsterCard monster={entry as Monster} />;
    case "monster-templates":
      return (
        <CardShell meta={{ title: (entry as MonsterTemplate).name, sub: "Template" }}>
          <MonsterTemplateView template={entry as MonsterTemplate} />
        </CardShell>
      );
    case "rules":
      return <RuleCard rule={entry as RuleEntry} section={ref.section} />;
    case "class-options":
      return (
        <CardShell meta={{ title: (entry as ClassOptionEntry).name }}>
          <ClassOptionView option={entry as ClassOptionEntry} />
        </CardShell>
      );
  }
}

function SpellCard({
  spell,
  cl,
  classNames,
}: {
  spell: SpellEntry;
  cl: number | undefined;
  classNames: Record<string, string>;
}) {
  const level = cl ?? defaultCasterLevel(spell);
  const damage = spellDamageParts(spell, level);
  const facts = [
    { label: "Casting Time", text: formatCastingTime(spell) },
    { label: "Components", text: formatSpellComponents(spell) },
    { label: "Range", text: formatSpellRange(spell, level) },
    ...formatSpellCoverage(spell),
    { label: "Duration", text: formatSpellDuration(spell, level) },
    { label: "Saving Throw", text: formatSpellSave(spell) },
    { label: "Spell Resistance", text: spell.sr ? capitalize(spell.sr) : null },
    {
      label: "Damage",
      text: damage.length > 0 ? damage.map(formatSpellDamagePart).join("; ") : null,
    },
    {
      label: "Class levels",
      text: classLevels(spell.learnedAt.class, classNames).join(", ") || null,
    },
  ].filter((fact): fact is { label: string; text: string } => Boolean(fact.text));

  return (
    <CardShell
      meta={{
        title: spell.name,
        sub: joinDot([
          schoolName(spell.school),
          `Level ${spell.level}`,
          spell.descriptors.join(", "),
        ]),
        assume: `CL ${level}`,
      }}
    >
      <dl className="print-facts">
        {facts.map((fact) => (
          <div key={fact.label} className="print-fact">
            <dt>{fact.label}</dt>
            <dd>{fact.text}</dd>
          </div>
        ))}
      </dl>
      <SpellText spell={spell} />
      <Sources sources={spell.sources} />
    </CardShell>
  );
}

/** A bestiary monster carries the tab's worksheet: templates, feats, and marked conditions. */
function MonsterCard({ monster }: { monster: Monster }) {
  const stored = readStoredWorksheet(() => sessionStorage, monster.id);
  const adjustments = worksheetAdjustments(stored.adjustments, stored.conditions);
  const result = adjustments.length > 0 ? applyAdjustments(monster, adjustments) : null;
  return (
    <CardShell meta={{ title: monster.name, sub: "Monster" }}>
      <MonsterView
        monster={result?.monster ?? monster}
        appliedLabels={adjustments.map((adjustment) => adjustment.label)}
        notes={result?.notes}
      />
    </CardShell>
  );
}

function SummonCard({
  printRef: ref,
  creature,
  monster,
}: {
  printRef: Extract<PrintRef, { kind: "summon" }>;
  creature: string;
  monster: Monster;
}) {
  const feats = new Set(ref.feats);
  const worksheet = summonWorksheet({
    spell: ref.spell,
    uptoLevel: ref.level,
    creatureId: creature,
    monster,
    feats,
    altLists: activeSummonAltLists(ref.spell, feats),
    templateKey: ref.template,
    evo: ref.evo,
    conditions: readStoredWorksheet(() => sessionStorage, creature).conditions,
  });
  return (
    <CardShell
      meta={{
        title: monster.name,
        sub: joinDot([
          `${SUMMON_SPELL_LABEL[ref.spell]} ${romanLevel(ref.level)}`,
          worksheet.found?.entry.note,
        ]),
        assume: ref.cl
          ? `CL ${ref.cl} · ${ref.cl} ${ref.cl === 1 ? "round" : "rounds"}`
          : "1 round per caster level",
      }}
    >
      <MonsterView
        monster={worksheet.result.monster}
        appliedLabels={worksheet.appliedLabels}
        notes={[...worksheet.result.notes, ...worksheet.notes]}
      />
    </CardShell>
  );
}

export function SummonRosterCard({
  printRef: ref,
}: {
  printRef: Extract<PrintRef, { kind: "summon" }>;
}) {
  const spell = SUMMON_SPELL_LABEL[ref.spell];
  const altLists = activeSummonAltLists(ref.spell, new Set(ref.feats));
  return (
    <CardShell
      meta={{
        title: `${spell} ${romanLevel(ref.level)}`,
        assume: ref.cl
          ? `CL ${ref.cl} · ${ref.cl} ${ref.cl === 1 ? "round" : "rounds"}`
          : "1 round per caster level",
      }}
    >
      {Array.from({ length: ref.level }, (_, index) => {
        const level = ref.level - index;
        const count =
          index === 0
            ? SUMMON_COUNTS.sameLevel
            : index === 1
              ? SUMMON_COUNTS.oneLower
              : SUMMON_COUNTS.twoOrMoreLower;
        const groups = [
          { label: spell, source: "Core Rulebook", rows: SUMMON_LISTS[ref.spell][level] ?? [] },
          ...altLists.map((key) => {
            const list = SUMMON_ALT_LISTS[key];
            return { label: list.label, source: list.source, rows: list.levels[level] ?? [] };
          }),
        ];
        return (
          <section key={level} className="prose">
            <h2>
              {romanLevel(level)} · {count} of the same kind
            </h2>
            {groups.map(
              ({ label, source, rows }) =>
                rows.length > 0 && (
                  <div key={label}>
                    <h3>
                      {label} · {source}
                    </h3>
                    <ul>
                      {rows.map((row) => (
                        <li key={row.label}>
                          {row.label}
                          {row.variants?.length
                            ? ` (${row.variants.map((variant) => variant.label).join(", ")})`
                            : ""}
                          {row.note ? `: ${row.note}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </section>
        );
      })}
    </CardShell>
  );
}

function RuleCard({ rule, section }: { rule: RuleEntry; section?: string }) {
  const slice = sliceRuleHtml(resolveRuleLinks(rule), section);
  const sectionTitle = section ? rule.sections.find((s) => s.id === section)?.title : undefined;
  const meta: CardMeta = slice.sliced
    ? { title: sectionTitle ?? rule.name, sub: rule.name }
    : {
        title: rule.name,
        sub: rule.path.length > 0 ? rule.path.map((link) => link.name).join(" › ") : "Rules",
      };
  return (
    <CardShell meta={meta}>
      {slice.html ? (
        <div className="prose sectioned-prose" dangerouslySetInnerHTML={{ __html: slice.html }} />
      ) : (
        <RuleContents rule={rule} />
      )}
      <Sources sources={rule.sources} />
    </CardShell>
  );
}
