import {
  SOHEI_WEAPON_GROUPS,
  SOHEI_WEAPON_TRAINING_LEVELS,
  soheiWeaponTrainingBonus,
} from "@pf1/engine";
import type { CharacterDoc } from "@pf1/schema";

import { setSoheiWeaponTrainingGroup } from "../../model/doc.js";
import { useCollapsed } from "../../state/useCollapsed.js";
import { Caret } from "../Caret.js";

type Updater = (fn: (doc: CharacterDoc) => CharacterDoc) => void;

interface SoheiWeaponTrainingPickerProps {
  doc: CharacterDoc;
  update: Updater;
}

/** The two groups whose rules name is longer than the slug (Ultimate Combat p. 60). */
const GROUP_LABELS: Record<string, string> = {
  monk: "Monk Weapons",
  thrown: "Thrown Weapons",
};

function groupLabel(slug: string): string {
  return (
    GROUP_LABELS[slug] ??
    slug
      .split("-")
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join(" ")
  );
}

/**
 * Sohei's Weapon Training group picks (Ultimate Combat p. 60). At 6th level
 * and every six levels thereafter (12th, 18th) a sohei picks one more group
 * from the six the archetype allows; each pick's own bonus grows every time a
 * later tier unlocks, exactly like the fighter's Weapon Training. The trained
 * groups also qualify for flurry of blows and ki strike.
 *
 * Hidden entirely unless the character is a chained monk with the sohei
 * archetype and has reached the feature's 6th-level grant.
 */
export function SoheiWeaponTrainingPicker({ doc, update }: SoheiWeaponTrainingPickerProps) {
  const monkLevel = doc.identity.classes.find((c) => c.tag === "monk")?.level ?? 0;
  const isSohei = (doc.build.archetypes ?? []).includes("monk:sohei");
  const [collapsed, toggleCollapsed] = useCollapsed("subsection:Sohei Weapon Training", false);

  if (monkLevel < 6 || !isSohei) return null;

  const groups = doc.build.soheiWeaponTrainingGroups ?? [];
  const unlockedTiers = SOHEI_WEAPON_TRAINING_LEVELS.filter((lvl) => monkLevel >= lvl).length;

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
        <h3>Weapon Training (Sohei)</h3>
        <Caret open={!collapsed} />
      </div>
      {!collapsed && (
        <>
          <p className="hint weapon-training-picker-hint">
            Pick a weapon group at 6th level and every six levels thereafter (12th, 18th). Each
            pick's own bonus grows every time a later tier unlocks. A sohei may flurry and use ki
            strike with any weapon in his trained groups.
          </p>
          {Array.from({ length: unlockedTiers }, (_, tierIndex) => {
            const grantLevel = SOHEI_WEAPON_TRAINING_LEVELS[tierIndex]!;
            const chosen = groups[tierIndex] ?? "";
            const bonus = soheiWeaponTrainingBonus(monkLevel, tierIndex);
            return (
              <div className="weapon-training-tier" key={tierIndex}>
                <label>
                  <span className="hint">
                    {grantLevel}th level{bonus > 0 ? ` (+${bonus})` : ""}
                  </span>
                  <select
                    className="weapon-training-select"
                    value={chosen}
                    onChange={(e) =>
                      update((d) =>
                        setSoheiWeaponTrainingGroup(d, tierIndex, e.target.value || null),
                      )
                    }
                  >
                    <option value="">None chosen</option>
                    {SOHEI_WEAPON_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {groupLabel(g)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
