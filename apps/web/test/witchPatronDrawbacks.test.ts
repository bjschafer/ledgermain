import { expect, it } from "bun:test";
import { loadRefData } from "@pf1/data-pipeline";
import { compute, deriveResourcePools } from "@pf1/engine";
import { patronAlignmentWarning } from "../src/model/alignment.js";
import { advanceRound } from "../src/model/buffs.js";
import { addClass, createEmptyDoc, setAlignment, setWitchPatron } from "../src/model/doc.js";
import { drainResource, syncDerivedPools } from "../src/model/resources.js";
import { restNewDay } from "../src/model/rest.js";
import { recordPatronDamage, setPatronBrightLight } from "../src/model/witchPatronDrawbacks.js";

const ref = loadRefData();
const witch = (patron: string) => setWitchPatron(addClass(createEmptyDoc("t"), "witch"), patron);

it("warns an ineligible Celestial Agenda witch without rejecting a build", () => {
  const doc = witch("celestial_agenda");
  expect(patronAlignmentWarning(setAlignment(doc, "NE"), ref)).toContain("requires");
  expect(patronAlignmentWarning(setAlignment(doc, "LG"), ref)).toBeUndefined();
});

it("remembers the Condition of All witch's alignment across changes and restores casting on return", () => {
  const doc = setWitchPatron(
    setAlignment(witch("healing"), "Lawful Neutral"),
    "the_condition_of_all",
  );
  const changed = setAlignment(doc, "LE");
  expect(compute(changed, ref).castingBlocked?.classTag).toBe("witch");
  expect(compute(setAlignment(changed, "LN"), ref).castingBlocked).toBeUndefined();
});

it("applies one round of Shadowbound blindness and leaves dazzle until the witch exits bright light", () => {
  const doc = witch("shadowbound");
  const base = compute(doc, ref);
  const exposed = setPatronBrightLight(doc, ref, true);
  expect(compute(exposed, ref).ac.normal).toBe(base.ac.normal - 2);
  expect(compute(exposed, ref).skills.per!.total).toBe(base.skills.per!.total - 1);
  const nextRound = advanceRound(exposed).doc;
  expect(compute(nextRound, ref).ac.normal).toBe(base.ac.normal);
  expect(compute(nextRound, ref).skills.per!.total).toBe(base.skills.per!.total - 1);
  expect(compute(setPatronBrightLight(nextRound, ref, false), ref).skills.per!.total).toBe(
    base.skills.per!.total,
  );
});

it("charges Infernal Contract damage once per preparation and requires it again after New Day", () => {
  const doc = witch("infernal_contract");
  expect(compute(doc, ref).castingBlocked?.reason).toContain("sacrifice");
  const paid = recordPatronDamage(doc, ref, 4);
  expect(paid.live.hp.current).toBe(doc.live.hp.current - 4);
  expect(compute(paid, ref).castingBlocked).toBeUndefined();
  expect(recordPatronDamage(paid, ref, 6).live.hp.current).toBe(paid.live.hp.current);
  const rest = restNewDay(paid, compute(paid, ref), ref);
  expect(rest.reminders.join(" ")).toContain("roll 1d6");
  expect(compute(rest.doc, ref).castingBlocked?.reason).toContain("sacrifice");
});

it("lets a Green Whispers witch take contact damage on consecutive rounds", () => {
  const doc = witch("green_whispers");
  const after = recordPatronDamage(recordPatronDamage(doc, ref, 2), ref, 3);
  expect(after.live.hp.current).toBe(doc.live.hp.current - 5);
  expect(recordPatronDamage(doc, ref, 4).live.hp.current).toBe(doc.live.hp.current);
});

it("refreshes the Fey Gifts reroll at New Day", () => {
  const doc = witch("fey_gifts");
  const pools = deriveResourcePools(doc, ref);
  const fey = pools.find((p) => p.name === "Fey Gifts")!;
  const spent = drainResource(syncDerivedPools(doc, pools), fey.id);
  expect(spent.live.resources[fey.id]?.used).toBe(1);
  expect(restNewDay(spent, undefined, ref).doc.live.resources[fey.id]?.used).toBe(0);
});
