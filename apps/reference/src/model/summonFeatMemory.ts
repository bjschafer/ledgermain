/** The reader's last summon feat toggles on this device: a player's feats don't change spell to spell. */
const STORAGE_KEY = "summon-feats";

export function loadStoredFeats(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function saveStoredFeats(feats: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(feats));
  } catch {
    // Private browsing / blocked storage: feats just won't persist across visits.
  }
}
