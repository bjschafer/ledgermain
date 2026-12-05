/**
 * Individual poisons and diseases a source can grant immunity to by name
 * ("immune to red ache", "pick one poison to be immune to"). Each becomes an
 * `immEffect.poison.<id>` / `immEffect.disease.<id>` slug in
 * `EFFECT_IMMUNITY_LABELS`, so a named grant never rounds up to the blanket
 * `poison`/`disease` immunity.
 *
 * Hand-authored: the reference data has no poison or disease catalog the
 * engine can read.
 */

export type PoisonVector = "contact" | "ingested" | "inhaled" | "injury";

export interface NamedPoison {
  label: string;
  vector: PoisonVector;
}

/**
 * The Core Rulebook's Sample Poisons table, less green prismatic poison (a
 * spell effect, not a substance anyone can be dosed with), so every entry is
 * a nonmagical poison. Option lists for "one specific poison" choices draw
 * from here.
 */
export const CORE_POISONS: Readonly<Record<string, NamedPoison>> = {
  arsenic: { label: "arsenic", vector: "ingested" },
  belladonna: { label: "belladonna", vector: "ingested" },
  blackAdderVenom: { label: "black adder venom", vector: "injury" },
  blackLotusExtract: { label: "black lotus extract", vector: "contact" },
  bloodroot: { label: "bloodroot", vector: "injury" },
  blueWhinnis: { label: "blue whinnis", vector: "injury" },
  burntOthurFumes: { label: "burnt othur fumes", vector: "inhaled" },
  darkReaverPowder: { label: "dark reaver powder", vector: "ingested" },
  deathblade: { label: "deathblade", vector: "injury" },
  dragonBile: { label: "dragon bile", vector: "contact" },
  drowPoison: { label: "drow poison", vector: "injury" },
  giantWaspPoison: { label: "giant wasp poison", vector: "injury" },
  greenbloodOil: { label: "greenblood oil", vector: "injury" },
  hemlock: { label: "hemlock", vector: "ingested" },
  idMoss: { label: "id moss", vector: "ingested" },
  insanityMist: { label: "insanity mist", vector: "inhaled" },
  kingsSleep: { label: "king's sleep", vector: "ingested" },
  largeScorpionVenom: { label: "large scorpion venom", vector: "injury" },
  lichDust: { label: "lich dust", vector: "ingested" },
  malyassRootPaste: { label: "malyass root paste", vector: "contact" },
  mediumSpiderVenom: { label: "medium spider venom", vector: "injury" },
  nightmareVapor: { label: "nightmare vapor", vector: "inhaled" },
  nitharit: { label: "nitharit", vector: "contact" },
  oilOfTaggit: { label: "oil of taggit", vector: "ingested" },
  purpleWormPoison: { label: "purple worm poison", vector: "injury" },
  sassoneLeafResidue: { label: "sassone leaf residue", vector: "contact" },
  shadowEssence: { label: "shadow essence", vector: "injury" },
  smallCentipedePoison: { label: "small centipede poison", vector: "injury" },
  stripedToadstool: { label: "striped toadstool", vector: "ingested" },
  tearsOfDeath: { label: "tears of death", vector: "contact" },
  terinavRoot: { label: "terinav root", vector: "contact" },
  ungolDust: { label: "ungol dust", vector: "inhaled" },
  wolfsbane: { label: "wolfsbane", vector: "ingested" },
  wyvernPoison: { label: "wyvern poison", vector: "injury" },
};

/** Named poisons from outside the Core Rulebook that a modeled source grants immunity to. */
const OTHER_POISONS: Readonly<Record<string, string>> = {
  // Serpent's Skull: a Mwangi plant toxin, one of Boarded in Mediogalti's picks.
  spiderVinePoison: "spider vine poison",
};

/** Named diseases a modeled source grants immunity to. */
const NAMED_DISEASES: Readonly<Record<string, string>> = {
  redAche: "red ache",
  bloodVeil: "blood veil",
  vorelsPhage: "Vorel's phage",
};

/** `poison.<id>` / `disease.<id>` → label, spread into `EFFECT_IMMUNITY_LABELS`. */
export const NAMED_AFFLICTION_IMMUNITY_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(CORE_POISONS).map(([id, p]) => [`poison.${id}`, p.label])),
  ...Object.fromEntries(Object.entries(OTHER_POISONS).map(([id, l]) => [`poison.${id}`, l])),
  ...Object.fromEntries(Object.entries(NAMED_DISEASES).map(([id, l]) => [`disease.${id}`, l])),
};
