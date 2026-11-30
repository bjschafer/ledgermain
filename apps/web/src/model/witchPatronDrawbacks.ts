import { witchPatronDrawback } from "@pf1/engine";
import type { CharacterDoc, RefData } from "@pf1/schema";
import { applyDamage } from "./hp.js";

export function setPatronBrightLight(
  doc: CharacterDoc,
  refData: RefData,
  bright: boolean,
): CharacterDoc {
  if (!witchPatronDrawback(doc, refData)?.drawback.lightBlindness) return doc;
  const light = doc.live.witchPatronLight;
  if (bright === (light?.bright ?? false)) return doc;
  const blinded = bright || (light?.blinded ?? false);
  return {
    ...doc,
    live: { ...doc.live, witchPatronLight: bright || blinded ? { bright, blinded } : undefined },
  };
}

export function recordPatronDamage(
  doc: CharacterDoc,
  refData: RefData,
  roll: number,
): CharacterDoc {
  const drawback = witchPatronDrawback(doc, refData)?.drawback;
  const die = drawback?.damageDie;
  if (!die || !Number.isInteger(roll) || roll < 1 || roll > die) return doc;
  const sacrifice = drawback.dailyReminder !== undefined;
  if (sacrifice && doc.live.witchPatronSacrificePaid) return doc;
  const damaged = applyDamage(doc, roll);
  return sacrifice
    ? { ...damaged, live: { ...damaged.live, witchPatronSacrificePaid: true } }
    : damaged;
}
