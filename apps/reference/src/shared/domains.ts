/**
 * Domain pages: cleric domains, cleric subdomains, and druid nature-bond
 * domains as one collection. The generator builds them; the browser imports
 * only the types.
 *
 * A page is its domain's description with every granted power placed in it
 * and stamped `data-section`, so a search hit on a power opens its paragraph.
 * Cleric and subdomain descriptions lost their power text when `@UUID` links
 * were resolved at data-build time (empty paragraphs remain), so those powers
 * are rendered from their class-feature entries. Druid domain prose still
 * carries its powers, which are stamped where they stand.
 */

import type {
  ClassFeature,
  ClassFeatureGrant,
  Domain,
  DruidDomain,
  SourceRef,
  Subdomain,
} from "@pf1/schema";

import { joinDot, slug } from "./format.js";

export type DomainKind = "domain" | "subdomain" | "druid";

export interface DomainLink {
  id: string;
  name: string;
}

export interface DomainPower {
  /** The `data-section` id stamped on this power in its page's `html`. */
  id: string;
  name: string;
  /** Class level the power arrives at; 0 means it comes with the domain. */
  level: number;
  /**
   * A subdomain power kept from its parent domain. Only the parent's page
   * indexes it, so a search for it returns one row, not one per subdomain.
   */
  inherited?: true;
}

export interface DomainEntry {
  id: string;
  name: string;
  kind: DomainKind;
  /** Druid domains only. */
  druidKind?: "animal" | "terrain";
  /** Subdomains only: the domains a cleric can take it in place of. */
  parents: DomainLink[];
  html: string;
  powers: DomainPower[];
  sources?: SourceRef[];
}

interface DomainInput {
  domains: Record<string, Domain>;
  subdomains: Record<string, Subdomain>;
  druidDomains: Record<string, DruidDomain>;
  features: Record<string, ClassFeature>;
}

const ABILITY_TYPE: Record<string, string> = { ex: "Ex", su: "Su", sp: "Sp" };

/** Where an unstamped power block goes: ahead of the spell list, which every description ends with. */
const SPELLS_HEAD = /<(?:h[2-4]|p)>\s*(?:<(?:strong|b)>\s*)?(?:Replacement )?Domain Spells/i;
const POWERS_HEADING = /<h[2-4]>\s*Domain Powers\s*<\/h[2-4]>/i;

/** `1st level`. A level-0 power comes with the domain, at 1st. */
export function powerLevelLabel(level: number): string {
  const n = Math.max(1, level);
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix} level`;
}

export function domainFacet(entry: DomainEntry): string {
  if (entry.kind === "subdomain") {
    return `Subdomain of ${entry.parents.map((p) => p.name).join(" or ")}`;
  }
  return entry.kind === "druid" ? `Druid domain · ${entry.druidKind}` : "Cleric domain";
}

/** e.g. `in Fire Domain · 6th level`. */
export function domainPowerFacet(entry: DomainEntry, power: DomainPower): string {
  return joinDot([`in ${entry.name}`, powerLevelLabel(power.level)]);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface Source {
  kind: DomainKind;
  doc: Domain | Subdomain | DruidDomain;
}

/**
 * Every domain page, keyed by URL id (the name slug: names carry "Domain" or
 * "Subdomain", so the three kinds don't collide). Throws on a dangling
 * feature or parent link rather than shipping a page with a power missing.
 */
export function buildDomainEntries(input: DomainInput): Record<string, DomainEntry> {
  const sources: Source[] = [
    ...Object.values(input.domains).map((doc) => ({ kind: "domain" as const, doc })),
    ...Object.values(input.subdomains).map((doc) => ({ kind: "subdomain" as const, doc })),
    ...Object.values(input.druidDomains).map((doc) => ({ kind: "druid" as const, doc })),
  ];

  const domainByTag = new Map<string, Domain>();
  for (const domain of Object.values(input.domains)) domainByTag.set(domain.tag, domain);

  const entries: Record<string, DomainEntry> = {};
  for (const { kind, doc } of sources) {
    const id = slug(doc.name);
    if (!id || id in entries) {
      throw new Error(`[domains] no unique URL id for "${doc.name}" (got "${id}")`);
    }
    const parents =
      kind === "subdomain"
        ? (doc as Subdomain).parentDomainTags.map((tag) => {
            const parent = domainByTag.get(tag);
            if (!parent) throw new Error(`[domains] ${doc.name}: no parent domain "${tag}"`);
            return parent;
          })
        : [];
    entries[id] = {
      id,
      name: doc.name,
      kind,
      ...(kind === "druid" ? { druidKind: (doc as DruidDomain).kind } : {}),
      parents: parents.map((p) => ({ id: slug(p.name), name: p.name })),
      ...placePowers(doc, parents, input.features),
      ...(doc.sources ? { sources: doc.sources } : {}),
    };
  }
  return entries;
}

function placePowers(
  doc: Domain | Subdomain | DruidDomain,
  parents: Domain[],
  features: Record<string, ClassFeature>,
): { html: string; powers: DomainPower[] } {
  const used = new Set<string>();
  const powers: DomainPower[] = [];
  const blocks: string[] = [];
  let html = (doc.description ?? "").replace(/<p>\s*<\/p>/g, "");

  const grants = [...doc.features].sort((a, b) => a.level - b.level);
  for (const grant of grants) {
    const feature = features[grant.featureId];
    if (!feature) throw new Error(`[domains] ${doc.name}: no class feature ${grant.featureId}`);
    // Foundry suffixes some names with their owner ("Strength Surge (Domain Power)").
    const name = feature.name.replace(/\s*\((?:Domain Power|CLE|Cleric)\)$/, "");
    const base = slug(name);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);

    const from = parents.find((p) => p.features.some((f) => f.featureId === grant.featureId));
    powers.push({ id, name, level: grant.level, ...(from ? { inherited: true as const } : {}) });

    // Prose that still states the power ("<p>Cavesight (Sp): …") is stamped in place.
    const runIn = new RegExp(`<p>(\\s*${escapeRegExp(name)}\\s*[(:])`, "i");
    if (runIn.test(html)) {
      html = html.replace(runIn, `<p data-section="${id}">$1`);
      continue;
    }
    blocks.push(powerBlock(id, name, grant, feature, from));
  }

  if (blocks.length > 0) {
    if (!POWERS_HEADING.test(html)) blocks.unshift("<h3>Domain Powers</h3>");
    const at = html.search(SPELLS_HEAD);
    const block = blocks.join("");
    html = at < 0 ? html + block : html.slice(0, at) + block + html.slice(at);
  }
  return { html, powers };
}

function powerBlock(
  id: string,
  name: string,
  grant: ClassFeatureGrant,
  feature: ClassFeature,
  from: Domain | undefined,
): string {
  const type = feature.abilityType ? ABILITY_TYPE[feature.abilityType] : undefined;
  const meta = joinDot([powerLevelLabel(grant.level), from ? `from the ${from.name}` : null]);
  return (
    `<section class="domain-power" data-section="${id}">` +
    `<h4>${escapeHtml(name)}${type ? ` (${type})` : ""}</h4>` +
    `<p class="domain-power-meta">${escapeHtml(meta)}</p>` +
    (feature.description ?? "") +
    `</section>`
  );
}
