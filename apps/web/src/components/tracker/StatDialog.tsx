import { useRef } from "react";

import type { ConditionalTotal, ModifierComponent } from "@pf1/schema";

import { SAVE_NAMES, signed } from "../../model/names.js";
import {
  ruleReferenceHref,
  RULE_TITLES,
  SAVE_RULE,
  type RuleTopic,
} from "../../model/referenceLinks.js";
import { d20Formula } from "../../model/rollFormula.js";
import { groupSituationalNotes } from "../../model/situationalNotes.js";
import type { BuilderProps } from "../builder/types.js";
import { Dialog } from "../Dialog.js";
import { Provenance, type ProvenanceCopy } from "../Provenance.js";
import { SituationalNoteList } from "../SituationalNotes.js";
import { ConditionalTotals } from "../StatSeal.js";
import { HpControls } from "./HpPanel.js";

/** A stat the phone strip can open. */
export type StripStat = "hp" | "ac" | "fort" | "ref" | "will" | "init";

interface StatBreakdown {
  title: string;
  /** The headline totals; AC has three sharing one breakdown. */
  totals: { label?: string; value: string }[];
  components: ModifierComponent[];
  conditionals?: ConditionalTotal[];
  unsignedConditionals?: boolean;
  rule?: RuleTopic;
  copy?: ProvenanceCopy;
}

function breakdownOf(stat: StripStat, sheet: BuilderProps["sheet"]): StatBreakdown {
  switch (stat) {
    case "hp":
      return {
        title: "Hit Points",
        totals: [{ label: "Max", value: String(sheet.hp.max) }],
        components: sheet.hp.components,
      };
    case "ac":
      return {
        title: "Armor Class",
        totals: [
          { label: "AC", value: String(sheet.ac.normal) },
          { label: "Touch", value: String(sheet.ac.touch) },
          { label: "Flat-footed", value: String(sheet.ac.flatFooted) },
        ],
        components: sheet.ac.components,
        conditionals: sheet.ac.conditionals,
        unsignedConditionals: true,
        rule: "armorClass",
      };
    case "init":
      return {
        title: "Initiative",
        totals: [{ value: signed(sheet.initiative.total) }],
        components: sheet.initiative.components,
        rule: "initiative",
        copy: { formula: d20Formula([sheet.initiative.total]), label: "initiative" },
      };
    default: {
      const save = sheet.saves[stat];
      const title = `${SAVE_NAMES[stat]} save`;
      return {
        title,
        totals: [{ value: signed(save.total) }],
        components: save.components,
        conditionals: save.conditionals,
        rule: SAVE_RULE[stat],
        copy: { formula: d20Formula([save.total]), label: title },
      };
    }
  }
}

/** Where a stat's total comes from, for the phone strip: the sheet's seal, opened in place. */
export function StatBreakdownDialog({
  stat,
  sheet,
  onClose,
}: {
  stat: StripStat;
  sheet: BuilderProps["sheet"];
  onClose: () => void;
}) {
  const b = breakdownOf(stat, sheet);
  const notes = groupSituationalNotes(sheet.situationalNotes ?? []);
  const own = stat === "hp" ? undefined : notes.get(stat);
  return (
    <Dialog title={b.title} onClose={onClose} compact atTop>
      <div className="stat-dialog">
        <div className="stat-dialog-totals">
          {b.totals.map((t) => (
            <div key={t.label ?? b.title} className="stat-dialog-total">
              <span className="stat-dialog-value num">{t.value}</span>
              {t.label ? <span className="stat-dialog-label">{t.label}</span> : null}
            </div>
          ))}
        </div>
        {b.conditionals?.length ? (
          <ConditionalTotals conditionals={b.conditionals} unsigned={b.unsignedConditionals} />
        ) : null}
        {own?.length ? (
          <SituationalNoteList id="stat-dialog-notes" notes={own} label={b.title} />
        ) : null}
        <Provenance
          title="Where it comes from"
          components={b.components}
          copy={b.copy}
          rule={
            b.rule ? { href: ruleReferenceHref(b.rule), subject: RULE_TITLES[b.rule] } : undefined
          }
        />
      </div>
    </Dialog>
  );
}

/** Damage and healing over whatever part of Play is on screen, closing once applied. */
export function HpDialog({ onClose, ...props }: BuilderProps & { onClose: () => void }) {
  const amountRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog title="Hit Points" onClose={onClose} compact atTop initialFocus={amountRef}>
      <div className="stat-dialog">
        <HpControls {...props} amountRef={amountRef} onApplied={onClose} />
      </div>
    </Dialog>
  );
}
