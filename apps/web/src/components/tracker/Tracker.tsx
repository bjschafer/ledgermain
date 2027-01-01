import { witchPatronDrawback } from "@pf1/engine";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { AbilityDcsPanel } from "./AbilityDcsPanel.js";
import { ActiveFormPanel } from "./ActiveFormPanel.js";
import { AfflictionsPanel } from "./AfflictionsPanel.js";
import { ArrangeBar, ArrangeTile, type ArrangeMove } from "./ArrangePlay.js";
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
import {
  DEFAULT_ARRANGEMENT,
  isDefaultArrangement,
  placePanel,
  stepPanel,
  zoneOf,
  type PlayArrangement,
  type PlayPanelId,
  type PlayZone,
} from "../../model/playArrangement.js";
import { xpEnabled } from "../../model/xp.js";
import { showToast } from "../../state/toast.js";
import { useTileDrag } from "../../state/useTileDrag.js";
import { PanelBoundary } from "../PanelBoundary.js";
import type { BuilderProps } from "../builder/types.js";

/**
 * The in-play tracker. Thin views over the pure live models (`model/hp`,
 * `model/buffs`, `model/conditions`, `model/resources`); each mutation flows
 * back through `update()` and the shared sheet recomputes live.
 *
 * Panels are ordered and grouped by how often they're touched at the table:
 * the combat loop first, then per-encounter toggles, companions, and reference.
 * The player can rearrange them (`model/playArrangement`), but only while
 * `arranging`, so nothing moves by accident mid-session.
 * Each panel is wrapped in a `.play-section` anchor whose `data-nav-*` feed the
 * sticky `PlayNav` jump rail (rendered from `App.tsx`'s layout header). Panels
 * self-hide when they don't apply; empty groups collapse away via CSS `:has`.
 *
 * On wide screens CSS moves the `beside` zone into a second column. The markup is the
 * same at every width, so crossing the breakpoint never remounts a panel and
 * loses a half-typed amount or an open dialog.
 *
 * Each is also wrapped in its own `PanelBoundary`, so one panel throwing during
 * a fight loses that panel and not the sheet.
 */

interface PlayPanel {
  label: string;
  node: ReactNode;
}

interface Group {
  name: string;
  action?: ReactNode;
  zone: PlayZone;
  /** Follows `zone` when stacked; its own column on wide screens. */
  beside?: PlayZone;
}

const ZONE_LABEL: Record<PlayZone, string> = {
  combat: "Combat",
  beside: "the second column",
  encounter: "Encounter",
  companions: "Companions",
  reference: "Reference",
};

/** Panels decide for themselves whether they apply, so only the page knows which are showing. */
function shownPanels(): Set<string> {
  const sections = document.querySelectorAll(".tracker-col .play-section");
  return new Set([...sections].filter((el) => el.querySelector(".panel")).map((el) => el.id));
}

export function Tracker({
  narrow,
  arrangement,
  onArrangementChange,
  arranging,
  onArrangingChange,
  ...props
}: BuilderProps & {
  narrow: boolean;
  arrangement: PlayArrangement;
  onArrangementChange: (next: PlayArrangement) => void;
  arranging: boolean;
  onArrangingChange: (arranging: boolean) => void;
}) {
  const patron = witchPatronDrawback(props.doc, props.refData);
  const [status, setStatus] = useState("");

  const panels: Record<PlayPanelId, PlayPanel | null> = {
    "play-pinned": props.doc.build.pins?.length
      ? { label: "Pinned", node: <PinnedPanel {...props} /> }
      : null,
    "play-hp": { label: "Hit Points", node: <HpPanel {...props} /> },
    "play-equipment": props.doc.build.equipmentSets?.length
      ? { label: "Equipment", node: <EquipmentPanel {...props} /> }
      : null,
    "play-buffs": { label: "Buffs", node: <BuffsPanel {...props} /> },
    "play-conditions": { label: "Conditions", node: <ConditionsPanel {...props} /> },
    "play-patron-drawback": patron
      ? {
          label: "Patron Drawback",
          node: (
            <PatronDrawbackPanel
              key={`${props.doc.id}:${patron.patron.id}`}
              {...props}
              name={patron.patron.name}
              drawback={patron.drawback}
            />
          ),
        }
      : null,
    "play-stances": { label: "Stances", node: <CombatStancesPanel {...props} /> },
    "play-spells": { label: "Spells", node: <PreparedSpellsPanel {...props} /> },
    "play-sla": { label: "Spell-Like", node: <SpellLikeAbilitiesPanel {...props} /> },
    "play-resources": { label: "Resources", node: <ResourcesPanel {...props} /> },
    "play-items": { label: "Items", node: <ItemsPanel {...props} /> },
    // The sheet beside the tracker already lists these; only a phone, where
    // the sheet hides behind a button, needs them repeated here.
    "play-abilitydcs": narrow
      ? { label: "Ability DCs", node: <AbilityDcsPanel {...props} /> }
      : null,
    "play-blast": { label: "Blast Loadout", node: <BlastLoadoutPanel {...props} /> },
    "play-rolls": { label: "Saved Rolls", node: <SavedRollsPanel {...props} /> },
    "play-deeds": { label: "Deeds", node: <DeedsPanel {...props} /> },
    "play-hero": heroPointsEnabled(props.doc)
      ? { label: "Hero Points", node: <HeroPointsPanel {...props} /> }
      : null,
    "play-form": { label: "Polymorph", node: <ActiveFormPanel {...props} /> },
    "play-aspects": { label: "Aspects", node: <ShifterAspectPanel {...props} /> },
    "play-changeshape": { label: "Change Shape", node: <SkinwalkerChangeShapePanel {...props} /> },
    "play-identity": { label: "Identity", node: <VigilanteIdentityPanel {...props} /> },
    "play-spirit": { label: "Séance", node: <MediumSpiritPanel {...props} /> },
    "play-sr": { label: "Spell Resistance", node: <SpellResistancePanel {...props} /> },
    "play-afflictions": { label: "Afflictions", node: <AfflictionsPanel {...props} /> },
    "play-familiar": { label: "Familiar", node: <FamiliarPanel {...props} /> },
    "play-companion": { label: "Companion", node: <CompanionPanel {...props} /> },
    "play-phantom": { label: "Phantom", node: <PhantomPanel {...props} /> },
    "play-eidolon": { label: "Eidolon", node: <EidolonPanel {...props} /> },
    "play-xp": xpEnabled(props.doc) ? { label: "Experience", node: <XpPanel {...props} /> } : null,
    "play-classfeatures": { label: "Class Features", node: <ClassFeaturesPanel {...props} /> },
    "play-feats": { label: "Feats", node: <FeatsPanel {...props} /> },
    "play-log": { label: "Session Log", node: <SessionLogPanel {...props} /> },
  };

  const groups: Group[] = [
    {
      name: "Combat",
      action: <NewDayBar {...props} />,
      zone: "combat",
      beside: "beside",
    },
    { name: "Encounter", zone: "encounter" },
    { name: "Companions", zone: "companions" },
    { name: "Reference", zone: "reference" },
  ];

  // A tile that changes zone is a new element, so its button loses focus.
  const refocus = useRef<{ id: PlayPanelId; move: ArrangeMove } | null>(null);
  useLayoutEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target) return;
    document
      .getElementById(target.id)
      ?.querySelector<HTMLElement>(`[data-arrange="${target.move}"]`)
      ?.focus();
  }, [arrangement]);

  const startDrag = useTileDrag(arranging, (id, zone, before) =>
    onArrangementChange(placePanel(arrangement, id, zone, before)),
  );

  const move = (id: PlayPanelId, label: string, how: ArrangeMove) => {
    const shown = shownPanels();
    const next =
      how === "column"
        ? placePanel(
            arrangement,
            id,
            zoneOf(arrangement, id) === "beside" ? "combat" : "beside",
            null,
          )
        : stepPanel(arrangement, id, how, shown);
    if (next === arrangement) return;
    refocus.current = { id, move: how };
    onArrangementChange(next);
    const zone = zoneOf(next, id);
    const visible = next[zone].filter((other) => shown.has(other));
    setStatus(`${label}: ${visible.indexOf(id) + 1} of ${visible.length} in ${ZONE_LABEL[zone]}.`);
  };

  const reset = () => {
    const previous = arrangement;
    onArrangementChange(DEFAULT_ARRANGEMENT);
    setStatus("");
    showToast({
      message: "Play panels back in their usual order",
      action: { label: "Undo", onAction: () => onArrangementChange(previous) },
    });
  };

  const renderZone = (group: string, zone: PlayZone) => (
    <>
      {arrangement[zone].map((id) => {
        const panel = panels[id];
        return panel ? (
          <div
            className="play-section"
            id={id}
            data-nav-label={panel.label}
            data-nav-group={group}
            key={id}
          >
            {arranging && (
              <ArrangeTile
                label={panel.label}
                onPointerDown={startDrag}
                onMove={(how) => move(id, panel.label, how)}
              />
            )}
            <PanelBoundary label={panel.label}>{panel.node}</PanelBoundary>
          </div>
        ) : null;
      })}
      {arranging && <p className="arrange-empty">Drop a panel here</p>}
    </>
  );

  return (
    <>
      {arranging && (
        <ArrangeBar
          status={status}
          canReset={!isDefaultArrangement(arrangement)}
          onReset={reset}
          onDone={() => {
            setStatus("");
            onArrangingChange(false);
          }}
        />
      )}
      <div className={arranging ? "tracker-col tracker-col--arranging" : "tracker-col"}>
        {groups.map((group) => (
          <section className="play-group" data-group={group.name} key={group.name}>
            {group.action ? (
              <div className="play-group-toolbar">
                <h3 className="play-group-head">{group.name}</h3>
                {!arranging && group.action}
              </div>
            ) : (
              <h3 className="play-group-head">{group.name}</h3>
            )}
            <div className="play-group-main" data-zone={group.zone}>
              {renderZone(group.name, group.zone)}
            </div>
            {group.beside ? (
              <div className="play-group-beside" data-zone={group.beside}>
                {arranging && (
                  <p className="arrange-zone-label">
                    Second column on a wide window, below Combat otherwise
                  </p>
                )}
                {renderZone(group.name, group.beside)}
              </div>
            ) : null}
          </section>
        ))}
      </div>
      {!arranging && (
        <button
          type="button"
          className="btn-ghost arrange-open"
          onClick={() => onArrangingChange(true)}
        >
          Arrange panels
        </button>
      )}
    </>
  );
}
