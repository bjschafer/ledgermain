import { witchPatronDrawback } from "@pf1/engine";
import type { ReactNode } from "react";

import { AbilityDcsPanel } from "./AbilityDcsPanel.js";
import { ActiveFormPanel } from "./ActiveFormPanel.js";
import { AfflictionsPanel } from "./AfflictionsPanel.js";
import { BlastLoadoutPanel } from "./BlastLoadoutPanel.js";
import { BuffsPanel } from "./BuffsPanel.js";
import { ClassFeaturesPanel } from "./ClassFeaturesPanel.js";
import { CombatStancesPanel } from "./CombatStancesPanel.js";
import { CompanionPanel } from "./CompanionPanel.js";
import { ConditionsPanel } from "./ConditionsPanel.js";
import { DeedsPanel } from "./DeedsPanel.js";
import { EidolonPanel } from "./EidolonPanel.js";
import { EquipmentPanel } from "./EquipmentPanel.js";
import { FamiliarPanel } from "./FamiliarPanel.js";
import { FeatsPanel } from "./FeatsPanel.js";
import { HeroPointsPanel } from "./HeroPointsPanel.js";
import { HpPanel } from "./HpPanel.js";
import { ItemsPanel } from "./ItemsPanel.js";
import { MediumSpiritPanel } from "./MediumSpiritPanel.js";
import { NewDayBar } from "./NewDayBar.js";
import { PatronDrawbackPanel } from "./PatronDrawbackPanel.js";
import { PhantomPanel } from "./PhantomPanel.js";
import { PinnedPanel } from "./PinnedPanel.js";
import { PreparedSpellsPanel } from "./PreparedSpellsPanel.js";
import { ResourcesPanel } from "./ResourcesPanel.js";
import { SavedRollsPanel } from "./SavedRollsPanel.js";
import { SessionLogPanel } from "./SessionLogPanel.js";
import { ShifterAspectPanel } from "./ShifterAspectPanel.js";
import { SkinwalkerChangeShapePanel } from "./SkinwalkerChangeShapePanel.js";
import { SpellLikeAbilitiesPanel } from "./SpellLikeAbilitiesPanel.js";
import { SpellResistancePanel } from "./SpellResistancePanel.js";
import { VigilanteIdentityPanel } from "./VigilanteIdentityPanel.js";
import { XpPanel } from "./XpPanel.js";
import { heroPointsEnabled } from "../../model/heroPoints.js";
import { xpEnabled } from "../../model/xp.js";
import { PanelBoundary } from "../PanelBoundary.js";
import type { BuilderProps } from "../builder/types.js";

/**
 * The in-play tracker. Thin views over the pure live models (`model/hp`,
 * `model/buffs`, `model/conditions`, `model/resources`); each mutation flows
 * back through `update()` and the shared sheet recomputes live.
 *
 * Panels are ordered and grouped by how often they're touched at the table:
 * the combat loop first, then per-encounter toggles, companions, and reference.
 * Each panel is wrapped in a `.play-section` anchor whose `data-nav-*` feed the
 * sticky `PlayNav` jump rail (rendered from `App.tsx`'s layout header). Panels
 * self-hide when they don't apply; empty groups collapse away via CSS `:has`.
 *
 * On wide screens CSS moves `beside` into a second column. The markup is the
 * same at every width, so crossing the breakpoint never remounts a panel and
 * loses a half-typed amount or an open dialog.
 *
 * Each is also wrapped in its own `PanelBoundary`, so one panel throwing during
 * a fight loses that panel and not the sheet.
 */

interface Section {
  id: string;
  label: string;
  node: ReactNode;
}

interface Group {
  name: string;
  action?: ReactNode;
  sections: Section[];
  /** Follows `sections` when stacked; its own column on wide screens. */
  beside?: Section[];
}

function renderSections(group: string, sections: Section[]) {
  return sections.map((section) => (
    <div
      className="play-section"
      id={section.id}
      data-nav-label={section.label}
      data-nav-group={group}
      key={section.id}
    >
      <PanelBoundary label={section.label}>{section.node}</PanelBoundary>
    </div>
  ));
}

export function Tracker(props: BuilderProps & { narrow: boolean }) {
  const heroOn = heroPointsEnabled(props.doc);
  const xpOn = xpEnabled(props.doc);
  const { narrow } = props;
  const patron = witchPatronDrawback(props.doc, props.refData);

  const groups: Group[] = [
    {
      name: "Combat",
      action: <NewDayBar {...props} />,
      sections: [
        ...(props.doc.build.pins?.length
          ? [{ id: "play-pinned", label: "Pinned", node: <PinnedPanel {...props} /> }]
          : []),
        { id: "play-hp", label: "Hit Points", node: <HpPanel {...props} /> },
        ...(props.doc.build.equipmentSets?.length
          ? [{ id: "play-equipment", label: "Equipment", node: <EquipmentPanel {...props} /> }]
          : []),
        { id: "play-buffs", label: "Buffs", node: <BuffsPanel {...props} /> },
        { id: "play-conditions", label: "Conditions", node: <ConditionsPanel {...props} /> },
        ...(patron
          ? [
              {
                id: "play-patron-drawback",
                label: "Patron Drawback",
                node: (
                  <PatronDrawbackPanel
                    key={`${props.doc.id}:${patron.patron.id}`}
                    {...props}
                    name={patron.patron.name}
                    drawback={patron.drawback}
                  />
                ),
              },
            ]
          : []),
        { id: "play-stances", label: "Stances", node: <CombatStancesPanel {...props} /> },
      ],
      beside: [
        { id: "play-spells", label: "Spells", node: <PreparedSpellsPanel {...props} /> },
        { id: "play-sla", label: "Spell-Like", node: <SpellLikeAbilitiesPanel {...props} /> },
        { id: "play-resources", label: "Resources", node: <ResourcesPanel {...props} /> },
        { id: "play-items", label: "Items", node: <ItemsPanel {...props} /> },
        // The sheet beside the tracker already lists these; only a phone, where
        // the sheet hides behind a button, needs them repeated here.
        ...(narrow
          ? [{ id: "play-abilitydcs", label: "Ability DCs", node: <AbilityDcsPanel {...props} /> }]
          : []),
        { id: "play-blast", label: "Blast Loadout", node: <BlastLoadoutPanel {...props} /> },
        { id: "play-rolls", label: "Saved Rolls", node: <SavedRollsPanel {...props} /> },
      ],
    },
    {
      name: "Encounter",
      sections: [
        { id: "play-deeds", label: "Deeds", node: <DeedsPanel {...props} /> },
        ...(heroOn
          ? [{ id: "play-hero", label: "Hero Points", node: <HeroPointsPanel {...props} /> }]
          : []),
        { id: "play-form", label: "Polymorph", node: <ActiveFormPanel {...props} /> },
        { id: "play-aspects", label: "Aspects", node: <ShifterAspectPanel {...props} /> },
        {
          id: "play-changeshape",
          label: "Change Shape",
          node: <SkinwalkerChangeShapePanel {...props} />,
        },
        { id: "play-identity", label: "Identity", node: <VigilanteIdentityPanel {...props} /> },
        { id: "play-spirit", label: "Séance", node: <MediumSpiritPanel {...props} /> },
        { id: "play-sr", label: "Spell Resistance", node: <SpellResistancePanel {...props} /> },
        { id: "play-afflictions", label: "Afflictions", node: <AfflictionsPanel {...props} /> },
      ],
    },
    {
      name: "Companions",
      sections: [
        { id: "play-familiar", label: "Familiar", node: <FamiliarPanel {...props} /> },
        { id: "play-companion", label: "Companion", node: <CompanionPanel {...props} /> },
        { id: "play-phantom", label: "Phantom", node: <PhantomPanel {...props} /> },
        { id: "play-eidolon", label: "Eidolon", node: <EidolonPanel {...props} /> },
      ],
    },
    {
      name: "Reference",
      sections: [
        ...(xpOn ? [{ id: "play-xp", label: "Experience", node: <XpPanel {...props} /> }] : []),
        {
          id: "play-classfeatures",
          label: "Class Features",
          node: <ClassFeaturesPanel {...props} />,
        },
        { id: "play-feats", label: "Feats", node: <FeatsPanel {...props} /> },
        { id: "play-log", label: "Session Log", node: <SessionLogPanel {...props} /> },
      ],
    },
  ];

  return (
    <div className="tracker-col">
      {groups.map((group) => (
        <section className="play-group" data-group={group.name} key={group.name}>
          {group.action ? (
            <div className="play-group-toolbar">
              <h3 className="play-group-head">{group.name}</h3>
              {group.action}
            </div>
          ) : (
            <h3 className="play-group-head">{group.name}</h3>
          )}
          <div className="play-group-main">{renderSections(group.name, group.sections)}</div>
          {group.beside ? (
            <div className="play-group-beside">{renderSections(group.name, group.beside)}</div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
