/**
 * End-to-end fixtures crossing the authored template definitions with the
 * applier, hand-computed from the published rules against a real vendored
 * monster. Pins the op-order rule that SR derives from the NEW (post-template)
 * CR: a celestial 5 HD creature is CR +1, so SR = (base CR + 1) + 5.
 */
import type { Monster } from "@pf1/schema";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { applyAdjustments } from "../src/model/adjust/apply.js";
import { conditionAdjustments } from "../src/model/adjust/conditions.js";
import { diffStatblock, explainAdjustments } from "../src/model/adjust/diff.js";
import {
  AUGMENT_SUMMONING,
  MOONLIGHT_SUMMONS,
  STARLIGHT_SUMMONS,
  statblockTemplate,
  SUMMON_GOOD_DIEHARD,
  SUMMON_NEUTRAL_WILL,
} from "../src/model/adjust/templates.js";

const here = dirname(fileURLToPath(import.meta.url));
const monstersPath = join(here, "../../../packages/data-pipeline/data/monsters.json");
const monsters = JSON.parse(readFileSync(monstersPath, "utf8")) as Record<string, Monster>;

const celestial = statblockTemplate("celestial")!;

describe("celestial lion (Bestiary: lion CR 3, 5d8+10, Str 21/Con 15/Cha 6)", () => {
  // 5 HD lands in the template's middle tier: resist 10, DR 5/evil, CR +1.
  const lion = monsters["lion"]!;
  const result = applyAdjustments(lion, [celestial]);

  it("steps CR before deriving SR, so SR = new CR + 5", () => {
    expect(result.monster.cr).toBe("4"); // 3 + 1 (HD 5 or more)
    expect(result.monster.xp).toBe(1200); // XP table row for CR 4
    expect(result.monster.sr).toBe("9"); // new CR 4 + 5
  });

  it("grants the middle-tier defenses at 5 HD", () => {
    expect(result.monster.dr).toBe("5/evil");
    expect(result.monster.resist).toBe("acid 10, cold 10, electricity 10");
  });

  it("appends darkvision and the substituted smite line", () => {
    expect(result.monster.senses).toBe("low-light vision, scent; Perception +9, darkvision 60 ft.");
    // {hd} = 5, Cha 6 gives a -2 modifier, but Bestiary p. 294 grants only the
    // "Charisma bonus (if any)", so the penalty is not applied to attacks.
    expect(result.monster.specialAttacks).toContain(
      "smite evil 1/day (swift action; adds no Charisma bonus to attack rolls and 5 to damage rolls against evil foes",
    );
  });

  it("leaves ability-driven numbers alone (celestial has no ability deltas)", () => {
    expect(result.monster.hp).toBe(lion.hp);
    expect(result.monster.melee).toBe(lion.melee);
    expect(result.monster.fort).toBe(lion.fort);
    expect(result.monster.cmb).toBe(lion.cmb);
  });
});

describe("smite takes only a positive Charisma bonus (Bestiary p. 294)", () => {
  // "adds its Charisma bonus (if any) to its attack rolls". A Cha penalty
  // (or a +0 modifier) is not a bonus, so it never touches the attack total.
  // Fiendish shares the Bestiary wording; entropic/resolute cite Bestiary 2
  // and counterpoised cites Champions of Balance p. 33, all "Cha bonus".
  it("negative Cha (ape, Cha 7 = -2): no attack bonus or penalty, HD damage", () => {
    const ape = monsters["ape_gorilla"]!;
    expect(ape.abilityScores?.cha).toBe(7);
    const r = applyAdjustments(ape, [celestial]);
    expect(r.monster.specialAttacks).toContain(
      "adds no Charisma bonus to attack rolls and 3 to damage rolls against evil foes",
    );
    // Celestial has no ability deltas, so the printed slam line is untouched.
    expect(r.monster.melee).toBe("2 slams +3 (1d6+2)");
  });

  it("zero Cha modifier (aballonian, Cha 11): no bonus, HD damage", () => {
    const aballonian = monsters["aballonian"]!;
    expect(aballonian.abilityScores?.cha).toBe(11);
    const r = applyAdjustments(aballonian, [celestial]);
    expect(r.monster.specialAttacks).toContain(
      "adds no Charisma bonus to attack rolls and 10 to damage rolls against evil foes",
    );
  });

  it("positive Cha (aasimar, Cha 14 = +2): the bonus applies, HD damage", () => {
    const aasimar = monsters["aasimar"]!;
    expect(aasimar.abilityScores?.cha).toBe(14);
    const r = applyAdjustments(aasimar, [celestial]);
    expect(r.monster.specialAttacks).toContain(
      "adds +2 to attack rolls and 1 to damage rolls against evil foes",
    );
  });

  it("reads the adjusted Cha: advanced's +4 turns aphorite's Cha 8 (-1) into 12 (+1)", () => {
    const aphorite = monsters["aphorite"]!;
    expect(aphorite.abilityScores?.cha).toBe(8);
    const r = applyAdjustments(aphorite, [statblockTemplate("advanced")!, celestial]);
    expect(r.monster.abilityScores?.cha).toBe(12);
    expect(r.monster.specialAttacks).toContain(
      "adds +1 to attack rolls and 1 to damage rolls against evil foes",
    );
  });

  it("fiendish, entropic, resolute, and counterpoised follow the same rule", () => {
    const ape = monsters["ape_gorilla"]!;
    for (const key of ["fiendish", "entropic", "resolute", "counterpoised"]) {
      const r = applyAdjustments(ape, [statblockTemplate(key)!]);
      expect(r.monster.specialAttacks).toContain("adds no Charisma bonus to attack rolls");
      expect(r.monster.specialAttacks).not.toContain("adds -2");
    }
  });
});

describe("celestial lion with Augment Summoning stacked", () => {
  const lion = monsters["lion"]!;
  const result = applyAdjustments(lion, [celestial, AUGMENT_SUMMONING]);

  it("applies +4 Str/+4 Con on top of the template", () => {
    expect(result.monster.abilityScores?.str).toBe(25); // 21 + 4, mod +5 -> +7
    expect(result.monster.abilityScores?.con).toBe(19); // 15 + 4, mod +2 -> +4
    expect(result.monster.hp).toBe(42); // 32 + conModDelta(2) * 5 HD
    expect(result.monster.hd).toBe("5d8+20"); // flat +10 -> +20
    expect(result.monster.fort).toBe("+8"); // +6 + 2
    // bite +7 (1d8+5 plus grab): dmg 5 == Str mod x1 (multi-attack tie-break), new 7.
    expect(result.monster.melee).toBe("bite +9 (1d8+7 plus grab), 2 claws +9 (1d4+7)");
  });

  it("keeps the template halves independent of the feat", () => {
    expect(result.monster.sr).toBe("9");
    expect(result.monster.dr).toBe("5/evil");
  });
});

describe("aerial eagle (Bestiary: eagle, Small animal, 1 HD, 10 ft., fly 80 ft. (average))", () => {
  const result = applyAdjustments(monsters["eagle"]!, [statblockTemplate("aerial")!]);

  it("gains the air subtype, darkvision, resist electricity 10, and 1 electricity on each natural attack", () => {
    expect(result.monster.subtypes).toEqual(["air"]);
    expect(result.monster.senses).toBe("low-light vision; Perception +10, darkvision 60 ft.");
    expect(result.monster.resist).toBe("electricity 10");
    expect(result.monster.melee).toBe(
      "2 talons +3 (1d4 plus 1 electricity), bite +3 (1d4 plus 1 electricity)",
    );
  });

  it("keeps the printed fly speed: the granted one caps at 10 ft. per HD (1 HD -> 10 ft.), below the printed 80", () => {
    expect(result.monster.speed).toBe("10 ft., fly 80 ft. (average)");
    expect(result.notes).toContainEqual({
      text: "Existing fly speed already meets or exceeds the granted 10 ft.; kept as printed.",
      severity: "info",
    });
  });

  it("stays CR 1/2 with no DR at 1 HD", () => {
    expect(result.monster.cr).toBe("1/2");
    expect(result.monster.dr).toBeUndefined();
  });
});

describe("aqueous wolf (Bestiary: wolf, Medium animal, 2 HD, 50 ft.)", () => {
  const result = applyAdjustments(monsters["wolf"]!, [statblockTemplate("aqueous")!]);

  it("swims at highest speed + 10 and adds 1 cold after the existing trip rider", () => {
    expect(result.monster.speed).toBe("50 ft., swim 60 ft.");
    expect(result.monster.melee).toBe("bite +2 (1d6+1 plus trip plus 1 cold)");
    expect(result.monster.subtypes).toEqual(["water"]);
    expect(result.monster.resist).toBe("cold 10");
  });
});

describe("chthonic / fiery / primordial lion (5 HD: the middle tier, CR +1)", () => {
  const lion = monsters["lion"]!;

  it("chthonic: burrow at half speed, DR 3/-, resist acid 15, 1d6 acid on bite and claws, CR 4", () => {
    const r = applyAdjustments(lion, [statblockTemplate("chthonic")!]);
    expect(r.monster.speed).toBe("40 ft., burrow 20 ft.");
    expect(r.monster.dr).toBe("3/-");
    expect(r.monster.resist).toBe("acid 15");
    expect(r.monster.melee).toBe(
      "bite +7 (1d8+5 plus grab plus 1d6 acid), 2 claws +7 (1d4+5 plus 1d6 acid)",
    );
    expect(r.monster.cr).toBe("4");
    expect(r.monster.subtypes).toEqual(["earth"]);
  });

  it("fiery: 2d6 fire at 5 HD, fire immunity, cold vulnerability, no resist line", () => {
    const r = applyAdjustments(lion, [statblockTemplate("fiery")!]);
    expect(r.monster.melee).toBe(
      "bite +7 (1d8+5 plus grab plus 2d6 fire), 2 claws +7 (1d4+5 plus 2d6 fire)",
    );
    expect(r.monster.immune).toBe("fire");
    expect(r.monster.weaknesses).toBe("vulnerability to cold");
    expect(r.monster.resist).toBeUndefined();
    expect(r.monster.dr).toBe("3/-");
  });

  it("primordial: SR = new CR 4 + 6, +10 ft. speed, bite (first on the priority list) steps 1d8 -> 1d10, two SLAs", () => {
    const r = applyAdjustments(lion, [statblockTemplate("primordial")!]);
    expect(r.monster.cr).toBe("4");
    expect(r.monster.sr).toBe("10");
    expect(r.monster.speed).toBe("50 ft.");
    expect(r.monster.melee).toBe("bite +7 (1d10+5 plus grab), 2 claws +7 (1d4+5)");
    expect(r.monster.dr).toBe("5/cold iron");
    expect(r.monster.spellsHtml).toBe(
      "<p><b>Spell-Like Abilities</b> (granted; 1/day each)<br>dancing lights, faerie fire</p>",
    );
  });
});

describe("primordial on manufactured-weapon and multi-natural-attack creatures", () => {
  it("hill giant: the greatclub is left alone and the slam (its only natural attack) steps 1d8 -> 1d10", () => {
    const r = applyAdjustments(monsters["giant_hill_giant"]!, [statblockTemplate("primordial")!]);
    expect(r.monster.melee).toBe("greatclub +14/+9 (2d8+10) or 2 slams +13 (1d10+7)");
    // "40 ft. (30 ft. in armor)": every printed speed moves, the armored one included.
    expect(r.monster.speed).toBe("50 ft. (40 ft. in armor)");
  });

  it("elephant (11 HD): slam outranks gore on the priority list; the third SLA tier prints a computed DC (Cha 7 -> DC 9)", () => {
    const r = applyAdjustments(monsters["elephant"]!, [statblockTemplate("primordial")!]);
    expect(r.monster.melee).toBe("gore +16 (2d8+10), slam +16 (2d8+10)");
    expect(r.monster.dr).toBe("10/cold iron");
    expect(r.monster.spellsHtml).toContain("dancing lights, faerie fire, lesser confusion (DC 9)");
  });
});

describe("dark wolf and counterpoised lion", () => {
  it("dark: darkvision appended, low-light vision already present so not duplicated, resist cold/electricity 5, SR = CR 1 + 5", () => {
    const r = applyAdjustments(monsters["wolf"]!, [statblockTemplate("dark")!]);
    expect(r.monster.senses).toBe("low-light vision, scent; Perception +8, darkvision 60 ft.");
    expect(r.monster.resist).toBe("cold 5, electricity 5");
    expect(r.monster.sr).toBe("6");
    expect(r.monster.dr).toBeUndefined();
  });

  it("counterpoised: the outer-plane shape with adamantine DR and smite bias", () => {
    const r = applyAdjustments(monsters["lion"]!, [statblockTemplate("counterpoised")!]);
    expect(r.monster.dr).toBe("5/adamantine");
    expect(r.monster.resist).toBe("cold 10, electricity 10, fire 10");
    expect(r.monster.sr).toBe("9");
    expect(r.monster.specialAttacks).toContain(
      "smite bias 1/day (swift action; adds no Charisma bonus to attack rolls and 5 to damage rolls against a chaotic evil, chaotic good, lawful evil, or lawful good foe",
    );
  });
});

describe("advanced wolf (Int 2: the published exception)", () => {
  const wolf = monsters["wolf"]!;
  const r = applyAdjustments(wolf, [statblockTemplate("advanced")!]);

  it("raises five scores by 4 and leaves Int at 2, with an info note", () => {
    expect(r.monster.abilityScores).toEqual({
      str: 17,
      dex: 19,
      con: 19,
      int: 2,
      wis: 16,
      cha: 10,
    });
    expect(r.notes).toContainEqual({
      text: "Intelligence not changed: the base score of 2 falls under the published exception (2 or less).",
      severity: "info",
    });
  });

  it("still ripples the other scores: hp, AC, CMB/CMD, Will, and the bite line", () => {
    expect(r.monster.hp).toBe(17); // 13 + conModDelta(2) * 2 HD
    expect(r.monster.ac).toBe(18); // 14 + 2 natural + 2 Dex
    expect(r.monster.will).toBe("+3");
    expect(r.monster.melee).toBe("bite +4 (1d6+4 plus trip)");
  });
});

describe("summon feat riders on a wolf", () => {
  it("Moonlight + Starlight + Summon Good Monster append immunities, feats, and SQ text", () => {
    const r = applyAdjustments(monsters["wolf"]!, [
      MOONLIGHT_SUMMONS,
      STARLIGHT_SUMMONS,
      SUMMON_GOOD_DIEHARD,
    ]);
    expect(r.monster.immune).toBe("confusion effects, sleep effects");
    expect(r.monster.feats).toBe("Skill Focus (Perception), Blind-Fight, Diehard");
    expect(r.monster.sq).toContain("sheds light as a light spell");
    expect(r.monster.sq).toContain("cold iron");
  });

  it("Summon Neutral Monster moves Will alone", () => {
    const r = applyAdjustments(monsters["lion"]!, [SUMMON_NEUTRAL_WILL]);
    expect(r.monster.will).toBe("+4");
    expect(r.monster.fort).toBe(monsters["lion"]!.fort);
    expect(r.monster.ref).toBe(monsters["lion"]!.ref);
  });
});

describe("statblock changes: base ape (Bestiary: ape, Large animal, 3d8+6, Str 15/Con 14)", () => {
  const ape = monsters["ape_gorilla"]!;
  const explain = (keys: string[], conditions: string[] = []) => {
    const adjustments = [
      ...keys.map((k) => (k === "augment" ? AUGMENT_SUMMONING : statblockTemplate(k)!)),
      ...conditionAdjustments(conditions),
    ];
    return explainAdjustments(ape, adjustments, applyAdjustments(ape, adjustments));
  };
  const find = (rows: ReturnType<typeof explain>["rows"], id: string) =>
    rows.find((row) => row.id === id);

  it("an unadjusted monster has nothing to show", () => {
    expect(explain([])).toEqual({ rows: [], byHand: [] });
  });

  it("Augment Summoning's +4 Str/Con is named as the source of every row it moves", () => {
    // Con 14 -> 18 is +2 mod on 3 HD: +6 hp (19 -> 25) and Fort +7 -> +9.
    const { rows, byHand } = explain(["augment"]);
    expect(rows.map((r) => [r.id, r.from, r.to, r.sources])).toEqual([
      ["hp", "19", "25", ["Augment Summoning"]],
      ["hd", "3d8+6", "3d8+12", ["Augment Summoning"]],
      ["fort", "+7", "+9", ["Augment Summoning"]],
      ["abilityScores:str", "15", "19", ["Augment Summoning"]],
      ["abilityScores:con", "14", "18", ["Augment Summoning"]],
      ["melee:2 slams", "2 slams +3 (1d6+2)", "2 slams +5 (1d6+4)", ["Augment Summoning"]],
      ["cmb", "+5", "+7", ["Augment Summoning"]],
      ["cmd", "17", "19", ["Augment Summoning"]],
    ]);
    expect(byHand).toEqual([]);
  });

  it("celestial + Augment Summoning + Shaken: sources split by who moved what, and net-zero values vanish", () => {
    const { rows } = explain(["celestial", "augment"], ["shaken"]);
    expect(find(rows, "hp")).toMatchObject({
      from: "19",
      to: "25",
      sources: ["Augment Summoning"],
    });
    expect(find(rows, "sr")).toMatchObject({ kind: "added", to: "7" });
    expect(find(rows, "sr")?.sources).toEqual([celestial.label]);
    expect(find(rows, "resist:cold #")).toMatchObject({ kind: "added", to: "cold 5" });
    expect(find(rows, "ref")).toMatchObject({ from: "+5", to: "+3", sources: ["Shaken"] });
    expect(find(rows, "will")).toMatchObject({ from: "+2", to: "+0", sources: ["Shaken"] });
    // Augment's +2 Con mod and Shaken's -2 both move Fort; the printed value is unchanged.
    expect(find(rows, "fort")).toBeUndefined();
    // Augment +2 attack, Shaken -2: the bonus holds and only the damage moves.
    expect(find(rows, "melee:2 slams")).toMatchObject({
      from: "2 slams +3 (1d6+2)",
      to: "2 slams +3 (1d6+4)",
      sources: ["Augment Summoning", "Shaken"],
    });
  });

  it("a marked condition alone never moves max hit points", () => {
    const { rows } = explain([], ["shaken"]);
    expect(rows.some((r) => r.id === "hp" || r.id === "hd")).toBe(false);
  });

  it("copies with independent conditions diff independently against the same base", () => {
    const shaken = explain(["augment"], ["shaken"]).rows;
    const clean = explain(["augment"]).rows;
    expect(find(shaken, "will")?.sources).toEqual(["Shaken"]);
    expect(find(clean, "will")).toBeUndefined();
    expect(find(shaken, "hp")).toEqual(find(clean, "hp"));
  });

  it("a text-only change is listed as by hand, with its source", () => {
    // syrinx's melee line can't be parsed, so Augment Summoning's Str gain can't reach it.
    const syrinx = monsters["syrinx"]!;
    const result = applyAdjustments(syrinx, [AUGMENT_SUMMONING]);
    const { rows, byHand } = explainAdjustments(syrinx, [AUGMENT_SUMMONING], result);
    expect(rows.some((r) => r.id.startsWith("melee"))).toBe(false);
    expect(byHand).toEqual([
      {
        text: "Melee line could not be parsed; adjust attack rolls by +2 and adjust damage by +2 by hand.",
        sources: ["Augment Summoning"],
      },
    ]);
  });
});

describe("diffStatblock pairs list items by name", () => {
  const base = {
    resist: "fire 5, cold 10",
    speed: "30 ft., climb 20 ft.",
    melee: "bite +4 (1d6+2), 2 claws +4 (1d4+2)",
  } as Monster;

  it("reports a raised value as a change, a new entry as added and a dropped one as removed", () => {
    const rows = diffStatblock(base, {
      resist: "fire 10, acid 5",
      speed: "40 ft., fly 60 ft. (good)",
      melee: "bite +6 (1d6+4), gore +6 (1d8+4)",
    } as Monster);
    expect(rows.map((r) => [r.id, r.kind, r.from, r.to])).toEqual([
      ["resist:fire #", "changed", "fire 5", "fire 10"],
      ["resist:cold #", "removed", "cold 10", undefined],
      ["resist:acid #", "added", undefined, "acid 5"],
      ["speed:# ft.", "changed", "30 ft.", "40 ft."],
      ["speed:climb # ft.", "removed", "climb 20 ft.", undefined],
      ["speed:fly # ft. (good)", "added", undefined, "fly 60 ft. (good)"],
      ["melee:bite", "changed", "bite +4 (1d6+2)", "bite +6 (1d6+4)"],
      ["melee:2 claws", "removed", "2 claws +4 (1d4+2)", undefined],
      ["melee:gore", "added", undefined, "gore +6 (1d8+4)"],
    ]);
  });

  it("splits only outside parentheses and ignores identical values", () => {
    expect(diffStatblock(base, { ...base })).toEqual([]);
    const rows = diffStatblock(
      { sq: "a (x, y)" } as Monster,
      { sq: "a (x, y), b (z; w)" } as Monster,
    );
    expect(rows.map((r) => [r.kind, r.to])).toEqual([["added", "b (z; w)"]]);
  });
});
