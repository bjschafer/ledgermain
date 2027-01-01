/**
 * Where each Play panel sits. Every panel always has a place, including ones
 * the current character doesn't show, so an arrangement made with one character
 * still holds for the next.
 *
 * `beside` is the second column on a wide window and follows Combat on any
 * other, which is what lets one arrangement serve every width.
 */
export const DEFAULT_ARRANGEMENT = {
  combat: [
    "play-pinned",
    "play-hp",
    "play-equipment",
    "play-buffs",
    "play-conditions",
    "play-patron-drawback",
    "play-stances",
  ],
  beside: [
    "play-spells",
    "play-sla",
    "play-resources",
    "play-items",
    "play-abilitydcs",
    "play-blast",
    "play-rolls",
  ],
  encounter: [
    "play-deeds",
    "play-hero",
    "play-form",
    "play-aspects",
    "play-changeshape",
    "play-identity",
    "play-spirit",
    "play-sr",
    "play-afflictions",
  ],
  companions: ["play-familiar", "play-companion", "play-phantom", "play-eidolon"],
  reference: ["play-xp", "play-classfeatures", "play-feats", "play-log"],
} as const;

export type PlayZone = keyof typeof DEFAULT_ARRANGEMENT;
export type PlayPanelId = (typeof DEFAULT_ARRANGEMENT)[PlayZone][number];
export type PlayArrangement = Readonly<Record<PlayZone, readonly PlayPanelId[]>>;

/** Top to bottom as Play stacks them in one column. */
const ZONES = Object.keys(DEFAULT_ARRANGEMENT) as PlayZone[];

function build(list: (zone: PlayZone) => PlayPanelId[]): Record<PlayZone, PlayPanelId[]> {
  return Object.fromEntries(ZONES.map((zone) => [zone, list(zone)])) as Record<
    PlayZone,
    PlayPanelId[]
  >;
}

export function zoneOf(arrangement: PlayArrangement, id: PlayPanelId): PlayZone {
  return ZONES.find((zone) => arrangement[zone].includes(id))!;
}

export function isDefaultArrangement(arrangement: PlayArrangement): boolean {
  return ZONES.every(
    (zone) =>
      arrangement[zone].join("|") === (DEFAULT_ARRANGEMENT[zone] as readonly string[]).join("|"),
  );
}

/**
 * Turn whatever was stored into a complete arrangement. A panel the saved one
 * doesn't know (the app has added it since) goes in its default zone, after the
 * closest default neighbor still there.
 */
export function readArrangement(stored: unknown): PlayArrangement {
  const saved = (stored ?? {}) as Partial<Record<PlayZone, unknown>>;
  const known = new Set<unknown>(ZONES.flatMap((zone) => [...DEFAULT_ARRANGEMENT[zone]]));
  const placed = new Set<unknown>();
  const result = build((zone) => {
    const ids = saved[zone];
    return (Array.isArray(ids) ? ids : []).filter((id): id is PlayPanelId => {
      if (!known.has(id) || placed.has(id)) return false;
      placed.add(id);
      return true;
    });
  });
  for (const zone of ZONES) {
    let at = 0;
    for (const id of DEFAULT_ARRANGEMENT[zone]) {
      const here = result[zone].indexOf(id);
      if (here >= 0) at = here + 1;
      else if (!placed.has(id)) result[zone].splice(at++, 0, id);
    }
  }
  return result;
}

/** Put a panel in `zone` ahead of `before`, or last when `before` is null. */
export function placePanel(
  arrangement: PlayArrangement,
  id: PlayPanelId,
  zone: PlayZone,
  before: PlayPanelId | null,
): PlayArrangement {
  if (id === before) return arrangement;
  const result = build((z) => arrangement[z].filter((other) => other !== id));
  const at = before ? result[zone].indexOf(before) : -1;
  result[zone].splice(at < 0 ? result[zone].length : at, 0, id);
  return result;
}

/**
 * Move a panel one place up or down, on into the neighboring zone at either
 * end. Steps over panels missing from `shown`: trading places with one the
 * player can't see would look like nothing happened.
 */
export function stepPanel(
  arrangement: PlayArrangement,
  id: PlayPanelId,
  direction: "up" | "down",
  shown: ReadonlySet<string>,
): PlayArrangement {
  const zone = zoneOf(arrangement, id);
  const ids = arrangement[zone];
  const at = ids.indexOf(id);
  const next = ZONES[ZONES.indexOf(zone) + (direction === "up" ? -1 : 1)];
  if (direction === "up") {
    const above = ids
      .slice(0, at)
      .reverse()
      .find((other) => shown.has(other));
    if (above) return placePanel(arrangement, id, zone, above);
    return next ? placePanel(arrangement, id, next, null) : arrangement;
  }
  const below = ids.findIndex((other, i) => i > at && shown.has(other));
  if (below >= 0) return placePanel(arrangement, id, zone, ids[below + 1] ?? null);
  return next ? placePanel(arrangement, id, next, arrangement[next][0] ?? null) : arrangement;
}
