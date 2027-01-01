/**
 * Pulls damage that repeats every round out of typed damage text: "5 bleed",
 * "1d6 fire per round", "3 acid for 4 rounds", "1 Con bleed". It runs before
 * the one-hit parser (`damageInput.ts`) because none of this lands now: PF1
 * bleed first hurts at the start of the victim's next turn.
 */
import { DAMAGE_TYPES, resolveDamageWord } from "@pf1/engine";
import type { AbilityId, OngoingDamage } from "@pf1/schema";

/** Ongoing damage as announced, before it joins a character. */
export type OngoingDamageInput = Omit<OngoingDamage, "id" | "due">;

const AMOUNT = String.raw`\b(?<amount>\d*d\d+(?:\s*[+-]\s*\d+)?|\d+)`;
const ABILITY = String.raw`(?<ability>str(?:ength)?|dex(?:terity)?|con(?:stitution)?|int(?:elligence)?|wis(?:dom)?|cha(?:risma)?)\b`;
const DAMAGE = String.raw`(?:(?:damage|dmg)\b)`;
const POINTS = String.raw`(?:(?:points?|pts?)\b\s*)?(?:of\b\s*)?`;
const EACH_ROUND = String.raw`(?:\/|\b(?:per|each|every|an?)\b)\s*(?:rounds?|rnds?|rds?|turns?)\b`;
const DURATION = String.raw`for\s*(?<rounds>\d+)\s*(?:rounds?|rnds?|rds?)\b`;
/** {@link DURATION} without its named group, which a pattern may hold only once. */
const DURATION_AHEAD = DURATION.replace("?<rounds>", "?:");
const TIMING = String.raw`(?:\s*${EACH_ROUND})?(?:\s*${DURATION})?`;

const TYPE_WORDS = DAMAGE_TYPES.flatMap((t) => [t.id, ...(t.aliases ?? [])])
  .concat(["a", "b", "c", "e", "f", "p", "s", "u", "w", "so", "ph", "elec"])
  .sort((a, b) => b.length - a.length);
const type = (group: string) => String.raw`(?<${group}>${TYPE_WORDS.join("|")})\b`;

/** "5 bleed", "1d4 points of Con bleed damage", "1 Con drain bleed for 3 rounds". */
const AMOUNT_THEN_BLEED = new RegExp(
  String.raw`${AMOUNT}\s*${POINTS}(?:${ABILITY}\s*)?(?:(?<drain>drain\b)|${DAMAGE})?\s*(?:of\b\s*)?\bbleed(?:ing)?\b(?:\s*${DAMAGE})?${TIMING}`,
  "g",
);
/** Stat-block order: "bleed 1d6", "bleed (2d4)", "bleed 1 Con". */
const BLEED_THEN_AMOUNT = new RegExp(
  String.raw`\bbleed(?:ing)?\b\s*(?:${DAMAGE}\s*)?(?:for\b|of\b)?\s*\(?\s*${AMOUNT}\s*\)?\s*${POINTS}(?:${ABILITY})?(?:\s*(?:(?<drain>drain\b)|${DAMAGE}))?${TIMING}`,
  "g",
);
/** "1d6 fire per round", "5 ongoing acid", "3 cold for 4 rounds". */
const AMOUNT_THEN_ONGOING = new RegExp(
  String.raw`${AMOUNT}\s*${POINTS}(?:${type("before")}\s*)?(?:${DAMAGE}\s*)?(?:\b(?:ongoing|persistent)\b(?:\s*${type("after")})?(?:\s*${DAMAGE})?|(?=${EACH_ROUND}|${DURATION_AHEAD}))${TIMING}`,
  "g",
);
/** "ongoing 5 fire", "persistent damage 1d6". */
const ONGOING_THEN_AMOUNT = new RegExp(
  String.raw`\b(?:ongoing|persistent)\b\s*(?:${DAMAGE}\s*)?(?:of\b\s*)?${AMOUNT}\s*${POINTS}(?:${type("before")})?(?:\s*${DAMAGE})?${TIMING}`,
  "g",
);

const PATTERNS: readonly { pattern: RegExp; bleed: boolean }[] = [
  { pattern: AMOUNT_THEN_BLEED, bleed: true },
  { pattern: BLEED_THEN_AMOUNT, bleed: true },
  { pattern: AMOUNT_THEN_ONGOING, bleed: false },
  { pattern: ONGOING_THEN_AMOUNT, bleed: false },
];

function readMatch(
  groups: Record<string, string | undefined>,
  bleed: boolean,
): OngoingDamageInput | undefined {
  const amount = groups["amount"]!.replace(/\s+/g, "");
  const perRound = amount.includes("d") ? amount.replace(/^d/, "1d") : Number(amount);
  const rounds = groups["rounds"];
  if (perRound === 0 || rounds === "0") return undefined;
  const ability = groups["ability"]?.slice(0, 3) as AbilityId | undefined;
  const word = groups["before"] ?? groups["after"];
  return {
    perRound,
    ...(bleed ? { bleed: true as const } : { type: word && resolveDamageWord(word) }),
    ...(ability && { ability, ...(groups["drain"] && { drain: true as const }) }),
    ...(rounds !== undefined && { remainingRounds: Number(rounds) }),
  };
}

/** Splits `raw` into its ongoing parts and the text the one-hit parser should still read. */
export function extractOngoing(raw: string): { ongoing: OngoingDamageInput[]; rest: string } {
  const ongoing: OngoingDamageInput[] = [];
  let rest = raw.toLowerCase();
  for (const { pattern, bleed } of PATTERNS) {
    rest = rest.replace(pattern, (...args) => {
      const input = readMatch(args.at(-1) as Record<string, string | undefined>, bleed);
      if (input) ongoing.push(input);
      return " ";
    });
  }
  return ongoing.length > 0 ? { ongoing, rest } : { ongoing, rest: raw };
}
