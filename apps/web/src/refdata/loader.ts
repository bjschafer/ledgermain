/**
 * Browser RefData loader. The Node-fs `loadRefData()` in @pf1/data-pipeline can't
 * run in the browser, so we `fetch` the vendored JSON that `scripts/copy-refdata.ts`
 * places under `public/data/`. This is the ONE module that knows how RefData
 * reaches the client, so the delivery mechanism can change without touching the
 * rest of the app.
 *
 * Collections are read through `refdata/cache.ts`, so only a data bump costs a
 * download. `meta.json` holds the per-file hashes that key that cache, so it is
 * fetched ahead of the rest and always revalidated.
 */
import type { RefData, RefDataMeta } from "@pf1/schema";

import { cachedJson, openRefDataCache } from "./cache.js";

const BASE = `${import.meta.env.BASE_URL}data`;

/** The served `meta.json`: `scripts/copy-refdata.ts` adds each served file's byte length. */
type ServedMeta = RefDataMeta & { sizes?: Record<string, number> };

async function fetchText(
  file: string,
  init?: RequestInit,
  onBytes?: (bytes: number) => void,
): Promise<string> {
  const res = await fetch(`${BASE}/${file}`, init);
  if (!res.ok) throw new Error(`Failed to load ${file}: ${res.status} ${res.statusText}`);
  if (!onBytes || !res.body) return await res.text();
  // Counted as the body streams in, so the loading screen can move. These are
  // decoded bytes, the unit `sizes` is in, not what crossed the wire.
  const counted = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        onBytes(chunk.byteLength);
        controller.enqueue(chunk);
      },
    }),
  );
  return await new Response(counted).text();
}

let progress = 0;
const progressListeners = new Set<() => void>();

/** How much of the dataset is in hand, from 0 to 1. Only ever grows. */
export function getRefDataProgress(): number {
  return progress;
}

export function subscribeRefDataProgress(listener: () => void): () => void {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

function reportProgress(fraction: number): void {
  // Whole percents: a report per network chunk would re-render the loading
  // screen hundreds of times for no visible change.
  const next = Math.min(1, Math.floor(fraction * 100) / 100);
  if (next <= progress) return;
  progress = next;
  for (const listener of progressListeners) listener();
}

let cache: Promise<RefData> | undefined;

/** Load (and memoise) the full normalized reference dataset. */
export function loadRefData(): Promise<RefData> {
  if (!cache) cache = fetchAll();
  return cache;
}

async function fetchAll(): Promise<RefData> {
  const meta = JSON.parse(await fetchText("meta.json", { cache: "no-cache" })) as ServedMeta;
  const store = await openRefDataCache(meta.hashes);

  // Progress is weighted by size: a handful of collections carry most of the
  // bytes, so counting files would sit near full while most of the download
  // is still to come. A cache hit counts whole once it has parsed. Every
  // `getJson` call below is made before any of them settles, so `total` is
  // complete before the first report.
  let total = 0;
  let arrived = 0;
  const arrive = (bytes: number) => {
    arrived += bytes;
    if (total > 0) reportProgress(arrived / total);
  };
  const getJson = <T>(file: string): Promise<T> => {
    const size = meta.sizes?.[file] ?? 0;
    total += size;
    let streamed = 0;
    const read = cachedJson(store, (f) =>
      fetchText(f, undefined, (bytes) => {
        streamed += bytes;
        arrive(bytes);
      }),
    );
    return read<T>(file).then((value) => {
      arrive(Math.max(0, size - streamed));
      return value;
    });
  };

  const [
    races,
    racialTraits,
    classes,
    classFeature,
    feats,
    traits,
    spells,
    buffs,
    items,
    itemAbilities,
    spellLists,
    domainSpellLists,
    bloodlineSpellLists,
    armors,
    weapons,
    archetypes,
    archetypeFeatures,
    domains,
    subdomains,
    subdomainSpellLists,
    druidDomains,
    druidDomainSpellLists,
    elementalSchoolSpellLists,
    wizardSchools,
    focusedSchools,
    ragePowers,
    hexes,
    shamanHexes,
    magusArcana,
    rogueTalents,
    ninjaTricks,
    slayerTalents,
    vigilanteTalents,
    vigilanteSocialTalents,
    arcanistExploits,
    investigatorTalents,
    kineticWildTalents,
    mesmeristTricks,
    mesmeristBoldStares,
    phrenicAmplifications,
    psychicDisciplines,
    occultistImplements,
    mediumSpirits,
    oracleMysteries,
    oracleCurses,
    witchPatrons,
    shamanSpirits,
    sorcererBloodlines,
    sorcererBloodlineMutations,
    bloodragerBloodlines,
    alchemistDiscoveries,
    monkKiPowers,
    monkStyleStrikes,
    cavalierOrders,
    shifterAspects,
    eidolonSubtypes,
    inquisitions,
    blessings,
  ] = await Promise.all([
    getJson<RefData["races"]>("races.json"),
    getJson<RefData["racialTraits"]>("racial-traits.json"),
    getJson<RefData["classes"]>("classes.json"),
    getJson<RefData["classFeatures"]>("class-features.json"),
    getJson<RefData["feats"]>("feats.json"),
    getJson<RefData["traits"]>("traits.json"),
    getJson<RefData["spells"]>("spells.json"),
    getJson<RefData["buffs"]>("buffs.json"),
    getJson<RefData["items"]>("items.json"),
    getJson<RefData["itemAbilities"]>("item-abilities.json"),
    getJson<RefData["spellLists"]>("spell-lists.json"),
    getJson<RefData["domainSpellLists"]>("domain-spell-lists.json"),
    getJson<RefData["bloodlineSpellLists"]>("bloodline-spell-lists.json"),
    getJson<RefData["armors"]>("armors.json"),
    getJson<RefData["weapons"]>("weapons.json"),
    getJson<RefData["archetypes"]>("archetypes.json"),
    getJson<RefData["archetypeFeatures"]>("archetype-features.json"),
    getJson<RefData["domains"]>("domains.json"),
    getJson<RefData["subdomains"]>("subdomains.json"),
    getJson<RefData["subdomainSpellLists"]>("subdomain-spell-lists.json"),
    getJson<RefData["druidDomains"]>("druid-domains.json"),
    getJson<RefData["druidDomainSpellLists"]>("druid-domain-spell-lists.json"),
    getJson<RefData["elementalSchoolSpellLists"]>("elemental-school-spell-lists.json"),
    getJson<RefData["wizardSchools"]>("wizard-schools.json"),
    getJson<RefData["focusedSchools"]>("focused-schools.json"),
    getJson<RefData["ragePowers"]>("rage-powers.json"),
    getJson<RefData["hexes"]>("hexes.json"),
    getJson<RefData["shamanHexes"]>("shaman-hexes.json"),
    getJson<RefData["magusArcana"]>("magus-arcana.json"),
    getJson<RefData["rogueTalents"]>("rogue-talents.json"),
    getJson<RefData["ninjaTricks"]>("ninja-tricks.json"),
    getJson<RefData["slayerTalents"]>("slayer-talents.json"),
    getJson<RefData["vigilanteTalents"]>("vigilante-talents.json"),
    getJson<RefData["vigilanteSocialTalents"]>("vigilante-social-talents.json"),
    getJson<RefData["arcanistExploits"]>("arcanist-exploits.json"),
    getJson<RefData["investigatorTalents"]>("investigator-talents.json"),
    getJson<RefData["kineticWildTalents"]>("kinetic-wild-talents.json"),
    getJson<RefData["mesmeristTricks"]>("mesmerist-tricks.json"),
    getJson<RefData["mesmeristBoldStares"]>("mesmerist-bold-stares.json"),
    getJson<RefData["phrenicAmplifications"]>("phrenic-amplifications.json"),
    getJson<RefData["psychicDisciplines"]>("psychic-disciplines.json"),
    getJson<RefData["occultistImplements"]>("occultist-implements.json"),
    getJson<RefData["mediumSpirits"]>("medium-spirits.json"),
    getJson<RefData["oracleMysteries"]>("oracle-mysteries.json"),
    getJson<RefData["oracleCurses"]>("oracle-curses.json"),
    getJson<RefData["witchPatrons"]>("witch-patrons.json"),
    getJson<RefData["shamanSpirits"]>("shaman-spirits.json"),
    getJson<RefData["sorcererBloodlines"]>("sorcerer-bloodlines.json"),
    getJson<RefData["sorcererBloodlineMutations"]>("sorcerer-bloodline-mutations.json"),
    getJson<RefData["bloodragerBloodlines"]>("bloodrager-bloodlines.json"),
    getJson<RefData["alchemistDiscoveries"]>("alchemist-discoveries.json"),
    getJson<RefData["monkKiPowers"]>("monk-ki-powers.json"),
    getJson<RefData["monkStyleStrikes"]>("monk-style-strikes.json"),
    getJson<RefData["cavalierOrders"]>("cavalier-orders.json"),
    getJson<RefData["shifterAspects"]>("shifter-aspects.json"),
    getJson<RefData["eidolonSubtypes"]>("eidolon-subtypes.json"),
    getJson<RefData["inquisitions"]>("inquisitions.json"),
    getJson<RefData["blessings"]>("blessings.json"),
  ]);
  store.flush();
  return {
    meta,
    races,
    racialTraits,
    classes,
    classFeatures: classFeature,
    feats,
    traits,
    spells,
    buffs,
    items,
    itemAbilities,
    spellLists,
    domainSpellLists,
    bloodlineSpellLists,
    armors,
    weapons,
    archetypes,
    archetypeFeatures,
    domains,
    subdomains,
    subdomainSpellLists,
    druidDomains,
    druidDomainSpellLists,
    elementalSchoolSpellLists,
    wizardSchools,
    focusedSchools,
    ragePowers,
    hexes,
    shamanHexes,
    magusArcana,
    rogueTalents,
    ninjaTricks,
    slayerTalents,
    vigilanteTalents,
    vigilanteSocialTalents,
    arcanistExploits,
    investigatorTalents,
    kineticWildTalents,
    mesmeristTricks,
    mesmeristBoldStares,
    phrenicAmplifications,
    psychicDisciplines,
    occultistImplements,
    mediumSpirits,
    oracleMysteries,
    oracleCurses,
    witchPatrons,
    shamanSpirits,
    sorcererBloodlines,
    sorcererBloodlineMutations,
    bloodragerBloodlines,
    alchemistDiscoveries,
    monkKiPowers,
    monkStyleStrikes,
    cavalierOrders,
    shifterAspects,
    eidolonSubtypes,
    inquisitions,
    blessings,
  };
}
