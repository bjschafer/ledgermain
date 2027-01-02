import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";
import { compute } from "@pf1/engine";
import type { CharacterDoc } from "@pf1/schema";

import { addBuff, makeActiveBuff, makeCustomBuff } from "../src/model/buffs.js";
import { parseDamageInput } from "../src/model/damageInput.js";
import { setCompanion } from "../src/model/companion.js";
import { createEmptyDoc } from "../src/model/doc.js";
import { addEidolonEvolution, setEidolon } from "../src/model/eidolon.js";
import {
  clearFamiliar,
  restFamiliar,
  setFamiliar,
  toggleSharedBuff,
} from "../src/model/familiar.js";
import { restHp } from "../src/model/hp.js";
import { setPhantom } from "../src/model/phantom.js";
import { restNewDay } from "../src/model/rest.js";
import {
  addOngoing,
  advanceClock,
  clockMessage,
  ongoingLabel,
  ongoingOf,
  ongoingViews,
  removeOngoing,
  setOngoingRounds,
  settleRoll,
  stopBleeding,
} from "../src/model/ongoingDamage.js";
import { extractOngoing, type OngoingDamageInput } from "../src/model/ongoingInput.js";
import { classifyTransition } from "../src/model/sessionLog.js";

const refData = loadRefData();

function character(...inputs: OngoingDamageInput[]): CharacterDoc {
  const doc = createEmptyDoc("char-1");
  const started: CharacterDoc = {
    ...doc,
    identity: { ...doc.identity, classes: [{ tag: "fighter", level: 10 }] },
    live: { ...doc.live, hp: { current: 50, temp: 0, nonlethal: 0 } },
  };
  return inputs.reduce((next, input) => addOngoing(next, input), started);
}

function withBuff(doc: CharacterDoc, target: string, value: string, rounds?: number): CharacterDoc {
  return addBuff(
    doc,
    makeCustomBuff("Ward", [{ formula: value, target, type: "untyped" }], {
      remainingRounds: rounds,
    }),
  );
}

const pass = (doc: CharacterDoc, rounds = 1) => advanceClock(doc, refData, rounds).doc;
const labels = (doc: CharacterDoc) => ongoingOf(doc).map(ongoingLabel);
const bleed = (perRound: number | string, rest: Partial<OngoingDamageInput> = {}) =>
  ({ perRound, bleed: true, ...rest }) as OngoingDamageInput;

describe("reading ongoing damage out of typed text", () => {
  const cases: [string, OngoingDamageInput][] = [
    ["5 bleed", bleed(5)],
    ["5 points of bleed damage", bleed(5)],
    ["1d6 bleed", bleed("1d6")],
    ["d4 bleed", bleed("1d4")],
    ["bleed 2d4+1", bleed("2d4+1")],
    ["bleed (1d6)", bleed("1d6")],
    ["5 bleeding per round", bleed(5)],
    ["5 bleed for 3 rounds", bleed(5, { remainingRounds: 3 })],
    ["bleed 5 for 3 rounds", bleed(5, { remainingRounds: 3 })],
    ["1 Con bleed", bleed(1, { ability: "con" })],
    ["1 point of Constitution damage bleed", bleed(1, { ability: "con" })],
    ["1d2 str drain bleed", bleed("1d2", { ability: "str", drain: true })],
    ["bleed 1 con", bleed(1, { ability: "con" })],
    ["1d6 fire per round", { perRound: "1d6", type: "fire" }],
    ["3 acid damage each round for 2 rounds", { perRound: 3, type: "acid", remainingRounds: 2 }],
    ["3 cold for 4 rounds", { perRound: 3, type: "cold", remainingRounds: 4 }],
    ["5 ongoing fire", { perRound: 5, type: "fire" }],
    ["ongoing 5 fire", { perRound: 5, type: "fire" }],
    ["5/round", { perRound: 5 }],
    ["5a/round", { perRound: 5, type: "acid" }],
    ["5 a round", { perRound: 5 }],
    ["3w per round", { perRound: 3, type: "weapon" }],
  ];
  for (const [text, expected] of cases) {
    it(text, () => {
      const parse = parseDamageInput(text);
      expect(parse.ongoing).toEqual([expected]);
      expect(parse.total).toBe(0);
      expect(parse.warnings).toEqual([]);
    });
  }

  it("keeps the hit itself apart from the bleed it starts", () => {
    for (const text of ["12 slashing and 5 bleed", "12 slashing plus bleed 5"]) {
      const parse = parseDamageInput(text);
      expect(parse.terms.map((t) => [t.amount, t.type])).toEqual([[12, "slashing"]]);
      expect(parse.ongoing).toEqual([bleed(5)]);
    }
    const mixed = parseDamageInput("12b 6c, 1d6 bleed");
    expect(mixed.total).toBe(18);
    expect(mixed.ongoing).toEqual([bleed("1d6")]);
  });

  it("leaves ordinary damage alone", () => {
    for (const text of ["17", "12 bludgeoning and 6 cold", "9 damage, 3 of which are cold"]) {
      expect(extractOngoing(text)).toEqual({ ongoing: [], rest: text });
    }
  });

  it("says where the amount goes when bleed is named without one beside it", () => {
    expect(parseDamageInput("9, 3 of which are bleed").warnings[0]).toContain("5 bleed");
  });
});

describe("bleed", () => {
  it("lands when the round advances, not when it starts", () => {
    const doc = character(bleed(5));
    expect(doc.live.hp.current).toBe(50);
    expect(pass(doc).live.hp.current).toBe(45);
  });

  it("deals one helping per round passed", () => {
    const doc = character(bleed(5));
    const five = pass(doc, 5);
    expect(five.live.hp.current).toBe(25);
    expect(five.live.round).toBe(6);
    let stepped = doc;
    for (let i = 0; i < 5; i++) stepped = pass(stepped);
    expect(five).toEqual(stepped);
  });

  // CRB, Special Abilities, "Damage Reduction" covers weapon attacks; bleed isn't one.
  it("ignores damage reduction but is soaked by temporary hit points", () => {
    const doc = withBuff(character(bleed(5)), "dr", "10");
    expect(compute(doc, refData).defenses?.dr?.length).toBe(1);
    expect(pass(doc).live.hp.current).toBe(45);
    const warded = { ...doc, live: { ...doc.live, hp: { current: 50, temp: 3, nonlethal: 0 } } };
    expect(pass(warded).live.hp).toEqual({ current: 48, temp: 0, nonlethal: 0 });
  });

  // CRB, Conditions, "Bleed": "Bleed effects do not stack with each other
  // unless they deal different kinds of damage... take the worse effect."
  it("keeps only the worst of the same kind", () => {
    expect(labels(character(bleed(5), bleed(3)))).toEqual(["5 bleed"]);
    expect(labels(character(bleed(3), bleed(5)))).toEqual(["5 bleed"]);
    expect(labels(character(bleed(3), bleed("1d8")))).toEqual(["1d8 bleed"]);
    expect(labels(character(bleed(5), bleed(5)))).toEqual(["5 bleed"]);
  });

  it("falls back to a weaker bleed that outlasts the worst one", () => {
    const doc = character(bleed(2), bleed(5, { remainingRounds: 2 }));
    expect(ongoingViews(doc, undefined).map((v) => v.coveredBy?.perRound)).toEqual([5, undefined]);
    expect(pass(doc, 3).live.hp.current).toBe(50 - 5 - 5 - 2);
  });

  // Same entry: ability bleed is a different kind, and "ability drain is worse
  // than ability damage."
  it("runs ability bleed alongside hit point bleed, drain over damage", () => {
    const doc = character(
      bleed(5),
      bleed(2, { ability: "con" }),
      bleed(1, { ability: "str" }),
      bleed(1, { ability: "con", drain: true }),
    );
    expect(labels(doc)).toEqual(["5 bleed", "1 Strength bleed", "1 Constitution drain bleed"]);
    const after = pass(doc, 2);
    expect(after.live.hp.current).toBe(40);
    expect(after.live.abilityDamage).toEqual({ str: 2 });
    expect(after.live.abilityDrain).toEqual({ con: 2 });
  });

  it("does nothing while you're immune, and resumes when the immunity ends", () => {
    const doc = withBuff(
      character(bleed(5), bleed(1, { ability: "con" })),
      "immEffect.bleed",
      "1",
      2,
    );
    expect(compute(doc, refData).defenses?.effectImmunities?.[0]?.qualifier).toBe("bleed");
    // The ward covers one advance and runs out on the second.
    expect(pass(doc).live.hp.current).toBe(50);
    expect(pass(doc, 3).live.hp.current).toBe(40);
  });

  it("stops every bleed at once and leaves burning alone", () => {
    const doc = character(bleed(5), bleed(1, { ability: "con" }), { perRound: 3, type: "fire" });
    expect(labels(stopBleeding(doc))).toEqual(["3 fire"]);
  });
});

describe("other ongoing damage", () => {
  it("meets resistance every round, and two sources both apply", () => {
    const doc = character({ perRound: 8, type: "fire" }, { perRound: 3, type: "fire" });
    expect(pass(doc).live.hp.current).toBe(39);
    // Resist 5 takes 5 off the 8 and all of the 3.
    expect(pass(withBuff(doc, "eres.fire", "5")).live.hp.current).toBe(47);
  });

  // Stoneskin CL 5 absorbs 50 in all, here with 10 left: it takes the first 10
  // and discharges, so the second source meets no DR.
  it("drops a ward's DR as soon as the ward is spent", () => {
    const spell = Object.values(refData.buffs).find((b) => b.name === "Stoneskin")!;
    const ward = { ...makeActiveBuff(spell, { casterLevel: 5 }), absorbed: 40 };
    const doc = addBuff(
      character({ perRound: 10, type: "bludgeoning" }, { perRound: 10, type: "bludgeoning" }),
      ward,
    );
    const after = pass(doc);
    expect(after.live.activeBuffs).toEqual([]);
    expect(after.live.hp.current).toBe(40);
  });

  it("ends after its last round", () => {
    const doc = character({ perRound: 4, type: "acid", remainingRounds: 2 });
    const done = pass(doc, 5);
    expect(done.live.hp.current).toBe(42);
    expect(done.live.ongoingDamage).toBeUndefined();
    expect(done.live.round).toBe(6);
  });

  it("ends on a night's rest", () => {
    expect(restHp(character(bleed(5)), 80).live.ongoingDamage).toBeUndefined();
  });
});

describe("dice", () => {
  it("owes one roll per round and deals nothing until it's entered", () => {
    const doc = pass(character(bleed("1d6")), 2);
    expect(doc.live.hp.current).toBe(50);
    const entry = ongoingOf(doc)[0]!;
    expect(entry.due).toBe(2);
    const sheet = compute(doc, refData);
    const once = settleRoll(doc, refData, sheet, entry.id, 4);
    expect(once.live.hp.current).toBe(46);
    expect(ongoingOf(once)[0]?.due).toBe(1);
    const twice = settleRoll(once, refData, sheet, entry.id, 2);
    expect(twice.live.hp.current).toBe(44);
    expect(settleRoll(twice, refData, sheet, entry.id, 6)).toBe(twice);
    expect(labels(twice)).toEqual(["1d6 bleed"]);
  });

  it("waits for the last roll after its rounds run out", () => {
    const doc = pass(character({ perRound: "1d6", type: "fire", remainingRounds: 1 }), 3);
    const entry = ongoingOf(doc)[0]!;
    expect(entry).toMatchObject({ due: 1, remainingRounds: 0 });
    const paid = settleRoll(doc, refData, compute(doc, refData), entry.id, 3);
    expect(paid.live.hp.current).toBe(47);
    expect(paid.live.ongoingDamage).toBeUndefined();
  });

  it("keeps an owed roll when a worse bleed takes over", () => {
    const doc = addOngoing(pass(character(bleed("1d4"))), bleed(6));
    expect(labels(doc)).toEqual(["1d4 bleed", "6 bleed"]);
    expect(pass(doc).live.hp.current).toBe(44);
  });
});

describe("creatures", () => {
  const menagerie = () =>
    setPhantom(
      setEidolon(
        setCompanion(setFamiliar(character(), "imp", "Nix"), "wolf", "Fang"),
        "biped",
        "Grix",
      ),
      "anger",
      "Shade",
    );

  it("bleeds each creature on its own, without touching anyone else", () => {
    for (const key of ["familiar", "animalCompanion", "eidolon", "phantom"] as const) {
      let doc = addOngoing(menagerie(), bleed(3), key);
      doc = addOngoing(doc, bleed(1, { ability: "dex" }), key);
      const after = pass(doc, 2);
      expect(after.live[key]?.damage).toBe(6);
      expect(after.live[key]?.abilityDamage).toEqual({ dex: 2 });
      expect(after.live.hp.current).toBe(50);
      expect(after.live.abilityDamage).toBeUndefined();
      expect(ongoingOf(stopBleeding(after, key), key)).toEqual([]);
      for (const other of ["familiar", "animalCompanion", "eidolon", "phantom"] as const) {
        if (other !== key) expect(after.live[other]).toEqual(doc.live[other]);
      }
    }
  });

  // Bestiary, Imp: DR 5/good or silver, Resist acid 10 and cold 10, immune to
  // fire and poison. None of that helps against bleed.
  it("applies a familiar's printed resistances and immunities, but not to bleed", () => {
    const hurt = (input: OngoingDamageInput) =>
      pass(addOngoing(menagerie(), input, "familiar")).live.familiar?.damage ?? 0;
    expect(hurt(bleed(4))).toBe(4);
    expect(hurt({ perRound: 12, type: "acid" })).toBe(2);
    expect(hurt({ perRound: 12, type: "fire" })).toBe(0);
    expect(hurt({ perRound: 12, type: "slashing" })).toBe(7);
    expect(hurt({ perRound: 12, type: "sonic" })).toBe(12);
  });

  // Bestiary, Creature Types: construct and undead traits include bleed immunity.
  it("reads bleed immunity out of construct and undead traits", () => {
    const clockwork = setFamiliar(character(), "clockwork-familiar", "Tick");
    const doc = addOngoing(clockwork, bleed(4), "familiar");
    expect(pass(doc).live.familiar?.damage ?? 0).toBe(0);
  });

  it("applies an eidolon's Immunity evolution", () => {
    const grix = addEidolonEvolution(menagerie(), "immunity", "fire");
    const doc = addOngoing(grix, { perRound: 5, type: "fire" }, "eidolon");
    const summoner: CharacterDoc = {
      ...doc,
      identity: { ...doc.identity, classes: [{ tag: "summoner", level: 10 }] },
    };
    expect(pass(summoner).live.eidolon?.damage ?? 0).toBe(0);
  });

  // Pathfinder Unchained, Eidolon Subtypes, Inevitable: at 16th level it gains
  // immunity to ability damage, ability drain and energy drain.
  it("applies an eidolon subtype's immunity to ability damage", () => {
    const base = menagerie();
    const inevitable = (level: number): CharacterDoc => ({
      ...base,
      identity: { ...base.identity, classes: [{ tag: "summonerUnchained", level }] },
      build: { ...base.build, eidolon: { ...base.build.eidolon!, subtype: "inevitable" } },
    });
    const conBleed = (level: number) =>
      pass(addOngoing(inevitable(level), bleed(2, { ability: "con" }), "eidolon")).live.eidolon;
    expect(conBleed(15)?.abilityDamage).toEqual({ con: 2 });
    expect(conBleed(16)?.abilityDamage).toBeUndefined();
  });

  it("applies resistance from a buff only to the creature it's shared with", () => {
    const warded = withBuff(menagerie(), "eres.sonic", "10");
    const shared = toggleSharedBuff(warded, warded.live.activeBuffs[0]!.instanceId);
    const both = (["familiar", "animalCompanion"] as const).reduce<CharacterDoc>(
      (d, key) => addOngoing(d, { perRound: 12, type: "sonic" }, key),
      shared,
    );
    const after = pass(both);
    expect(after.live.familiar?.damage).toBe(2);
    expect(after.live.animalCompanion?.damage).toBe(12);
  });

  it("waits for a creature's roll and says whose it is", () => {
    const doc = addOngoing(
      addOngoing(menagerie(), bleed("1d6"), "animalCompanion"),
      bleed(2),
      "familiar",
    );
    const result = advanceClock(doc, refData);
    expect(clockMessage(doc, result)).toEqual({
      text: "Nix took 2 bleed · Roll 1d6 bleed for Fang",
      owedBy: "animalCompanion",
    });
    const id = ongoingOf(result.doc, "animalCompanion")[0]!.id;
    const sheet = compute(result.doc, refData);
    const paid = settleRoll(result.doc, refData, sheet, id, 5, "animalCompanion");
    expect(paid.live.animalCompanion?.damage).toBe(5);
    expect(classifyTransition(result.doc, paid)).toMatchObject({
      line: { text: "Fang took 5 damage from bleed" },
      undoable: true,
    });
  });

  it("logs a creature's bleed, as one undoable round", () => {
    const calm = menagerie();
    const doc = addOngoing(calm, bleed(3), "familiar");
    expect(classifyTransition(calm, doc)?.line.text).toBe("Nix: taking 3 bleed each round");
    expect(classifyTransition(doc, pass(doc))).toMatchObject({
      line: { text: "Round 2 · Nix took 3 damage from bleed" },
      undoable: true,
    });
  });

  it("keeps removing a bleeding creature an undo step", () => {
    const doc = addOngoing(menagerie(), bleed(3), "familiar");
    expect(classifyTransition(doc, clearFamiliar(doc))).toMatchObject({
      line: { text: "Nix: 3 bleed ended" },
      undoable: true,
    });
  });

  it("names the bleed that was stopped while a weaker one runs on", () => {
    for (const worse of [5, "1d12"]) {
      const weaker = addOngoing(menagerie(), bleed(2), "familiar");
      const both = pass(addOngoing(weaker, bleed(worse, { remainingRounds: 3 }), "familiar"));
      const id = ongoingOf(both, "familiar").find((e) => e.perRound === worse)!.id;
      const stopped = removeOngoing(both, id, "familiar");
      expect(classifyTransition(both, stopped)?.line.text).toBe(`Nix: ${worse} bleed ended`);
    }
  });

  it("ends on the creature's own rest, and everyone's ends on a new day", () => {
    const doc = addOngoing(addOngoing(menagerie(), bleed(3), "familiar"), bleed(3), "eidolon");
    expect(ongoingOf(restFamiliar(doc), "familiar")).toEqual([]);
    const morning = restNewDay(doc, compute(doc, refData), refData);
    expect(ongoingOf(morning.doc, "familiar")).toEqual([]);
    expect(ongoingOf(morning.doc, "eidolon")).toEqual([]);
    expect(morning.summary).toContain("ongoing damage ended");
  });
});

describe("what the player is told", () => {
  it("sums each kind across the rounds and names the rolls still owed", () => {
    const doc = character(bleed(5), { perRound: "1d6", type: "fire" });
    expect(clockMessage(doc, advanceClock(doc, refData, 2))).toEqual({
      text: "Took 10 bleed · HP 50→40 · Roll 1d6 fire",
      owedBy: "self",
    });
    const quiet = character();
    expect(clockMessage(quiet, advanceClock(quiet, refData))).toBeUndefined();
  });

  it("logs a round that hurt as one step undo can take back", () => {
    const doc = character(bleed(5));
    expect(classifyTransition(doc, pass(doc))).toEqual({
      line: {
        text: "Round 2 · Took 5 damage from bleed (50 to 45)",
        tone: "damage",
        kind: "round",
      },
      undoable: true,
    });
    const quiet = character();
    expect(classifyTransition(quiet, pass(quiet))?.undoable).toBe(false);
  });

  it("logs hit points lost in the same round a Con bleed lowers the maximum", () => {
    const doc = character(bleed(5), bleed(2, { ability: "con" }));
    expect(classifyTransition(doc, pass(doc), { maxHpMoved: true })?.line.text).toBe(
      "Round 2 · Took 5 damage from bleed (50 to 45), took 2 Constitution damage",
    );
  });

  it("keeps a resisted roll and a duration edit as undo steps", () => {
    const doc = pass(withBuff(character({ perRound: "1d6", type: "fire" }), "eres.fire", "10"));
    const id = ongoingOf(doc)[0]!.id;
    const resisted = settleRoll(doc, refData, compute(doc, refData), id, 4);
    expect(resisted.live.hp.current).toBe(50);
    expect(classifyTransition(doc, resisted)).toMatchObject({
      line: { text: "Ongoing damage had no effect" },
      undoable: true,
    });
    expect(classifyTransition(doc, setOngoingRounds(doc, id, 3))).toMatchObject({
      line: { text: "1d6 fire for 3 rounds" },
      undoable: true,
    });
  });

  it("logs the bleed starting, getting worse and stopping", () => {
    const line = (a: CharacterDoc, b: CharacterDoc) => classifyTransition(a, b)?.line.text;
    const three = character(bleed(3));
    const five = addOngoing(three, bleed(5));
    expect(line(character(), three)).toBe("Taking 3 bleed each round");
    expect(line(three, five)).toBe("Taking 5 bleed each round");
    expect(line(five, stopBleeding(five))).toBe("5 bleed ended");
  });
});
