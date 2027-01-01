/**
 * Ranking for the Settings search. Pure: the component feeds it the targets it
 * found in the rendered panels, so a panel that is not on screen can never match.
 */

/** Extra words people reach for, keyed by the Settings section id they belong to. */
const SECTION_ALIASES: Record<string, string[]> = {
  "settings-text-size": ["font size", "font", "zoom", "bigger text", "larger text", "display"],
  "settings-play-layout": [
    "arrange",
    "reorder",
    "move",
    "drag",
    "order",
    "columns",
    "panels",
    "export layout",
    "import layout",
  ],
  "settings-sheet-side": ["layout", "column", "swap", "move", "left", "right", "ability scores"],
  "settings-skill-list": ["skills", "untrained", "fold", "hide"],
  "settings-hp-mode": ["hp", "hit points", "hit dice", "rolled", "average", "level up"],
  "settings-rest": ["sleep", "overnight", "new day", "healing", "natural healing"],
  "settings-hero": ["hero"],
  "settings-xp": ["xp", "exp", "experience", "advancement", "milestone", "level up", "track"],
  "settings-fcb": ["fcb", "favoured class", "favored class bonus"],
  "settings-cleric-wis": ["cleric", "channel energy", "wisdom", "charisma"],
  "settings-early-bonus": ["bonus spells", "spell slots", "caster", "ability score"],
  "settings-encumbrance": ["weight", "carrying", "load", "capacity"],
  "settings-fractional": ["bab", "base attack", "saves", "stacking"],
  "settings-background-skills": ["skills", "background"],
  "settings-polymorph": ["wild shape", "shapechange", "druid", "beast shape", "forms"],
  "settings-alignment": ["paladin", "class restrictions", "alignment"],
  "settings-gm-grants": ["gm", "bonus feats", "skill ranks", "feat slots", "extra"],
  "settings-stat-overrides": ["override", "manual", "ac", "cmd", "cmb", "initiative", "saves"],
  "settings-export-import": [
    "backup",
    "back up",
    "download",
    "save file",
    "restore",
    "json",
    "pathbuilder",
    "hero lab",
    "spellbook",
    "markdown",
    "move device",
    "transfer",
  ],
  "settings-share": ["share", "link", "public", "send", "read only"],
  "settings-account": [
    "account",
    "sign in",
    "sign out",
    "log in",
    "log out",
    "login",
    "discord",
    "sync",
    "device name",
  ],
  "settings-print": ["pdf", "paper", "printer"],
  "settings-whats-new": ["changelog", "updates", "release notes", "new"],
  "settings-coverage": ["missing", "gaps", "unsupported", "coverage"],
  "settings-about": ["license", "legal", "ogl", "credits", "version", "attribution", "paizo"],
  "settings-support": ["feedback", "bug", "contact", "help", "donate"],
  "settings-danger": ["delete", "reset", "remove", "wipe", "erase", "start over", "destructive"],
  "settings-erase-account": ["delete", "erase", "server", "privacy", "data", "account"],
};

const GROUP_ALIASES: Record<string, string[]> = {
  "Variants & House Rules": ["house rules", "house rule", "houserule", "homebrew", "variant"],
};

export interface SearchTarget<T> {
  sectionId: string;
  group: string;
  /** Rail label of the panel the target lives in. */
  sectionLabel: string;
  /** Panel heading, searched alongside the rail label. */
  sectionTitle: string;
  /** Visible label: the panel's own for a section, the option or button text for a control. */
  label: string;
  kind: "section" | "control";
  ref: T;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function matchesTokens(tokens: readonly string[], haystack: readonly string[]): boolean {
  return tokens.every((t) => haystack.some((w) => w.startsWith(t)));
}

/** Targets matching every word of `query` by word prefix, best first; empty for a blank query. */
export function searchSettings<T>(
  targets: readonly SearchTarget<T>[],
  query: string,
): SearchTarget<T>[] {
  const tokens = words(query);
  if (tokens.length === 0) return [];
  const phrase = tokens.join(" ");

  const scored: { target: SearchTarget<T>; score: number; order: number }[] = [];
  targets.forEach((target, order) => {
    const own = words(
      target.kind === "section" ? `${target.label} ${target.sectionTitle}` : target.label,
    );
    let score: number | null = null;
    if (matchesTokens(tokens, own)) {
      score = words(target.label).join(" ").startsWith(phrase) ? 0 : 1;
    } else if (target.kind === "section") {
      const aliases = [
        ...(SECTION_ALIASES[target.sectionId] ?? []),
        ...(GROUP_ALIASES[target.group] ?? []),
      ];
      // A whole alias phrase, or each word landing in the alias list.
      const aliasWords = aliases.flatMap(words);
      if (
        aliases.some((a) => words(a).join(" ").startsWith(phrase)) ||
        matchesTokens(tokens, [...own, ...aliasWords])
      ) {
        score = 2;
      }
    }
    if (score === null) return;
    scored.push({ target, score: score + (target.kind === "control" ? 10 : 0), order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.map((s) => s.target);
}
