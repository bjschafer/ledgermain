import { describe, expect, test } from "bun:test";
import type { Monster } from "@pf1/schema";

import {
  advanceRound,
  castingStorageKey,
  castingView,
  clampDamage,
  DAMAGE_CAP,
  decodeCasting,
  decodeTrackState,
  EMPTY_TRACK,
  encodeCasting,
  encodeTrackState,
  hpStatus,
  isCastingEmpty,
  isTrackEmpty,
  NO_CASTING,
  setManualDuration,
  startNewCasting,
  stepBackRound,
  type Casting,
  clampCopies,
  copiesStorageKey,
  MAX_COPIES,
  trackStorageKey,
} from "../src/model/track.js";

function monster(overrides: Partial<Monster>): Monster {
  return {
    id: "m1",
    name: "Test Creature",
    uuid: "Compendium.pf1.test.Item.m1",
    cr: "1",
    ...overrides,
  };
}

describe("track state codec", () => {
  test("null, garbage, and non-object input all decode to empty", () => {
    expect(decodeTrackState(null)).toEqual(EMPTY_TRACK);
    expect(decodeTrackState("")).toEqual(EMPTY_TRACK);
    expect(decodeTrackState("{not json")).toEqual(EMPTY_TRACK);
    expect(decodeTrackState('"a string"')).toEqual(EMPTY_TRACK);
    expect(decodeTrackState("null")).toEqual(EMPTY_TRACK);
  });

  test("malformed fields collapse individually", () => {
    expect(decodeTrackState('{"damage":"seven","conditions":"dazed"}')).toEqual(EMPTY_TRACK);
    expect(decodeTrackState('{"damage":-4,"conditions":["dazed",7,null],"adjustments":5}')).toEqual(
      {
        damage: 0,
        conditions: ["dazed"],
        adjustments: [],
      },
    );
  });

  test("round-trips a real record", () => {
    const state = { damage: 17, conditions: ["dazed", "shaken"], adjustments: ["celestial"] };
    expect(decodeTrackState(encodeTrackState(state))).toEqual(state);
  });

  test("damage clamps to [0, cap] and truncates", () => {
    expect(clampDamage(-3)).toBe(0);
    expect(clampDamage(4.9)).toBe(4);
    expect(clampDamage(Number.NaN)).toBe(0);
    expect(clampDamage(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampDamage(DAMAGE_CAP + 1)).toBe(DAMAGE_CAP);
  });

  test("emptiness is all three fields at rest", () => {
    expect(isTrackEmpty(EMPTY_TRACK)).toBe(true);
    expect(isTrackEmpty({ damage: 1, conditions: [], adjustments: [] })).toBe(false);
    expect(isTrackEmpty({ damage: 0, conditions: ["prone"], adjustments: [] })).toBe(false);
    expect(isTrackEmpty({ damage: 0, conditions: [], adjustments: ["giant"] })).toBe(false);
  });
});

describe("hp status", () => {
  // CRB "Injury and Death" (pp. 189-191): disabled at exactly 0 hp, dying on
  // negatives, dead at negative hp equal to the Con score.
  const wolf = monster({ creatureType: "animal", abilityScores: { con: 15 }, hp: 13 });

  test("above zero has no status", () => {
    expect(hpStatus(wolf, 13)).toEqual({ kind: "up", text: null });
    expect(hpStatus(wolf, 1).kind).toBe("up");
  });

  test("exactly 0 is disabled, linked to the condition entry", () => {
    const status = hpStatus(wolf, 0);
    expect(status.kind).toBe("disabled");
    expect(status.conditionId).toBe("disabled");
  });

  test("negatives short of -Con are dying and name the death threshold", () => {
    const status = hpStatus(wolf, -1);
    expect(status.kind).toBe("dying");
    expect(status.conditionId).toBe("unconscious");
    expect(status.text).toContain("-15");
    expect(hpStatus(wolf, -14).kind).toBe("dying");
  });

  test("at or below -Con is dead", () => {
    expect(hpStatus(wolf, -15).kind).toBe("dead");
    expect(hpStatus(wolf, -30).kind).toBe("dead");
  });

  // Bestiary undead and construct traits: destroyed when reduced to 0 hp.
  // The nonability rule says the same for any creature with no Con score.
  test("undead, constructs, and no-Con creatures are destroyed at 0", () => {
    const skeleton = monster({ creatureType: "undead", abilityScores: {} });
    const golem = monster({ creatureType: "construct", abilityScores: {} });
    const noCon = monster({ creatureType: "outsider", abilityScores: { str: 20 } });
    for (const m of [skeleton, golem, noCon]) {
      expect(hpStatus(m, 1).kind).toBe("up");
      expect(hpStatus(m, 0).kind).toBe("destroyed");
      expect(hpStatus(m, -5).kind).toBe("destroyed");
    }
  });

  // Bestiary regeneration: the creature cannot die while its regeneration
  // functions, so a dying/dead reading carries the caveat.
  test("regeneration adds a cannot-die caveat to dying and dead readings", () => {
    const troll = monster({
      creatureType: "humanoid",
      abilityScores: { con: 23 },
      hp: 63,
      hpNote: "regeneration 5 (acid or fire)",
    });
    expect(hpStatus(troll, -5).regenerationCaveat).toBeDefined();
    expect(hpStatus(troll, -30).kind).toBe("dead");
    expect(hpStatus(troll, -30).regenerationCaveat).toBeDefined();
    expect(hpStatus(troll, 0).regenerationCaveat).toBeUndefined();
    expect(hpStatus(wolf, -5).regenerationCaveat).toBeUndefined();
  });
});

describe("copy storage keys", () => {
  test("keeps the original key for the first copy so pre-copies records still load", () => {
    expect(trackStorageKey("wolf", 0)).toBe("track:wolf");
    expect(trackStorageKey("wolf", 1)).toBe("track:wolf#2");
    expect(trackStorageKey("wolf", 4)).toBe("track:wolf#5");
    expect(copiesStorageKey("wolf")).toBe("track:wolf:copies");
  });

  test("clamps the copy count to 1..MAX_COPIES and survives junk", () => {
    expect(clampCopies(0)).toBe(1);
    expect(clampCopies(3)).toBe(3);
    expect(clampCopies(99)).toBe(MAX_COPIES);
    expect(clampCopies(Number.NaN)).toBe(1);
    expect(clampCopies(2.7)).toBe(2);
  });
});

describe("summon casting countdown", () => {
  const advance = (c: Casting, cl: number | undefined, times: number) => {
    for (let i = 0; i < times; i++) c = advanceRound(c, cl);
    return c;
  };

  // Summon monster: duration 1 round/level (CRB spell list), so CL 6 is 6 rounds.
  test("CL 6 counts 6 down to 0, flags the last round, and clamps there", () => {
    expect(castingView(NO_CASTING, 6)).toMatchObject({ duration: 6, left: 6, phase: "running" });
    const five = advance(NO_CASTING, 6, 5);
    expect(castingView(five, 6)).toMatchObject({ left: 1, phase: "last", elapsed: 5 });
    const spent = advance(five, 6, 1);
    expect(castingView(spent, 6)).toMatchObject({ left: 0, phase: "expired", elapsed: 6 });
    // Extra advances never run elapsed past the duration or left below zero.
    expect(advanceRound(spent, 6)).toBe(spent);
  });

  test("undoing a mistaken advance steps back, including out of the expired state", () => {
    const spent = advance(NO_CASTING, 3, 3);
    expect(castingView(spent, 3).phase).toBe("expired");
    const back = stepBackRound(spent, 3);
    expect(castingView(back, 3)).toMatchObject({ left: 1, phase: "last" });
    expect(stepBackRound(NO_CASTING, 3)).toBe(NO_CASTING);
    const one = advance(NO_CASTING, 3, 1);
    const undone = stepBackRound(one, 3);
    expect(undone.elapsed).toBe(0);
    expect(isCastingEmpty(undone)).toBe(true);
  });

  test("unknown CL has no expiry until a duration is typed, and advancing waits for one", () => {
    const fresh = castingView(NO_CASTING, undefined);
    expect(fresh).toMatchObject({ duration: null, left: null, phase: "unknown" });
    expect(advanceRound(NO_CASTING, undefined)).toBe(NO_CASTING);
    const manual = setManualDuration(NO_CASTING, 4);
    expect(castingView(manual, undefined)).toMatchObject({ duration: 4, left: 4 });
    expect(castingView(advance(manual, undefined, 4), undefined).phase).toBe("expired");
    // Blank, zero, fractional, and oversized entries clear rather than guess.
    for (const bad of [undefined, 0, -2, 2.5, 100, Number.NaN]) {
      expect(setManualDuration(manual, bad).manualDuration).toBeUndefined();
    }
  });

  test("a caster level wins over a typed duration", () => {
    const manual = setManualDuration(NO_CASTING, 4);
    expect(castingView(manual, 9)).toMatchObject({ duration: 9, left: 9 });
  });

  test("changing CL mid-fight keeps the rounds spent and reports the change", () => {
    const two = advance(NO_CASTING, 6, 2);
    expect(castingView(two, 6).clChange).toBeNull();
    // 6 -> 8: 2 spent of 8, 6 left.
    expect(castingView(two, 8)).toMatchObject({
      elapsed: 2,
      left: 6,
      clChange: { from: 6, to: 8 },
    });
    // 6 -> 2: already spent, so expired, with elapsed preserved rather than discarded.
    expect(castingView(two, 2)).toMatchObject({ elapsed: 2, left: 0, phase: "expired" });
    // Lowered below the spent rounds: advancing is blocked and Back lands on the last round.
    const over = advance(NO_CASTING, 6, 5);
    expect(castingView(over, 3)).toMatchObject({ left: 0, elapsed: 5 });
    expect(advanceRound(over, 3)).toBe(over);
    expect(castingView(stepBackRound(over, 3), 3)).toMatchObject({ left: 1, phase: "last" });
    // CL removed entirely: elapsed survives, no expiry is invented.
    expect(castingView(two, undefined)).toMatchObject({ elapsed: 2, left: null, phase: "unknown" });
  });

  test("changing CL before any round passes records nothing to report", () => {
    expect(castingView(NO_CASTING, 8).clChange).toBeNull();
    const one = advance(NO_CASTING, 8, 1);
    expect(one.castCl).toBe(8);
    expect(castingView(stepBackRound(one, 8), 5).clChange).toBeNull();
  });

  test("a new casting refills everything and forgets the typed duration", () => {
    const used = advance(setManualDuration(NO_CASTING, 5), undefined, 3);
    const fresh = startNewCasting();
    expect(castingView(fresh, 6)).toMatchObject({ left: 6, elapsed: 0 });
    expect(castingView(fresh, undefined).phase).toBe("unknown");
    expect(used.elapsed).toBe(3);
  });

  test("storage key is per creature, apart from the copies' records", () => {
    expect(castingStorageKey("celestial-eagle")).toBe("track:celestial-eagle:casting");
    expect(castingStorageKey("a")).not.toBe(trackStorageKey("a", 0));
    expect(castingStorageKey("a")).not.toBe(copiesStorageKey("a"));
  });

  test("round-trips and tolerates corrupt or foreign saved state", () => {
    const real: Casting = { elapsed: 4, manualDuration: 7, castCl: 7 };
    expect(decodeCasting(encodeCasting(real))).toEqual(real);
    for (const raw of [null, "", "not json", "[]", "7", "null", '"x"']) {
      expect(decodeCasting(raw)).toEqual(NO_CASTING);
    }
    // Each bad field falls back on its own; a track record under the wrong key reads as empty.
    expect(decodeCasting('{"elapsed":-3,"manualDuration":"7","castCl":99}')).toEqual({
      elapsed: 0,
    });
    expect(decodeCasting('{"elapsed":2.5}')).toEqual({ elapsed: 0 });
    expect(decodeCasting('{"elapsed":3,"castCl":0}')).toEqual({ elapsed: 3 });
    expect(decodeCasting('{"damage":4,"conditions":["prone"],"adjustments":[]}')).toEqual(
      NO_CASTING,
    );
    expect(decodeCasting('{"elapsed":1e9}')).toEqual({ elapsed: 0 });
  });
});
