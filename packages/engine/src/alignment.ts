export const ALIGNMENT_LABELS: Readonly<Record<string, string>> = {
  LG: "Lawful Good",
  NG: "Neutral Good",
  CG: "Chaotic Good",
  LN: "Lawful Neutral",
  N: "Neutral",
  CN: "Chaotic Neutral",
  LE: "Lawful Evil",
  NE: "Neutral Evil",
  CE: "Chaotic Evil",
};

const ALIGNMENT_NAME_TO_CODE = new Map(
  Object.entries(ALIGNMENT_LABELS).map(([code, label]) => [label.toLowerCase(), code]),
);

export function normalizeAlignmentCode(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  return Object.hasOwn(ALIGNMENT_LABELS, upper)
    ? upper
    : ALIGNMENT_NAME_TO_CODE.get(trimmed.toLowerCase());
}
