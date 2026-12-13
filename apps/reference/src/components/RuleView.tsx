import type { RuleEntry, RuleLink } from "@pf1/schema";
import { useMemo } from "react";

import { detailHref } from "../hooks/useHashRoute.js";
import { SectionedProse, Sources } from "./parts.js";

/**
 * One rules page: its own text, a jump list of its headings, and the pages
 * filed under it two levels deep, so a chapter or section page doubles as its
 * own table of contents. `section` (from `?s=`) scrolls to and marks the
 * heading or paragraph a search hit named.
 */
export function RuleView({ rule, section }: { rule: RuleEntry; section?: string }) {
  // The pipeline marks cross-page links as `data-rule`; only this site knows its routes.
  const html = useMemo(() => resolveRuleLinks(rule), [rule]);

  return (
    <>
      <SectionedProse
        html={html}
        sections={rule.sections}
        section={section}
        href={(id) => detailHref("rules", rule.id, id)}
      />

      <RuleContents rule={rule} />

      <Sources sources={rule.sources} />
    </>
  );
}

/** The pipeline marks cross-page links as `data-rule`; only this site knows its routes. */
export function resolveRuleLinks(rule: RuleEntry): string {
  return rule.html.replace(
    /<a data-rule="([^"]+)">/g,
    (_, id: string) => `<a href="${detailHref("rules", id)}">`,
  );
}

/** The pages filed under this one, two levels deep: a chapter doubles as its own contents. */
export function RuleContents({ rule }: { rule: RuleEntry }) {
  if (rule.children.length === 0) return null;
  return (
    <nav className="rule-children" aria-label={rule.html ? "In this section" : "Contents"}>
      {rule.html && <h2 className="rule-children-title">In this section</h2>}
      <ul>
        {rule.children.map((child) => (
          <li key={child.id}>
            <a className="rule-child" href={detailHref("rules", child.id)}>
              {child.name}
            </a>
            {child.children && (
              <ul className="rule-grandchildren">
                {child.children.map((grand) => (
                  <li key={grand.id}>
                    <a href={detailHref("rules", grand.id)}>{grand.name}</a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** "Rules › Combat Rules › Special Attacks", standing in for the back link on a rules page. */
export function RuleTrail({ path }: { path: RuleLink[] }) {
  return (
    <nav className="back-link rule-trail" aria-label="Breadcrumb">
      <a href="#/rules">Rules</a>
      {path.map((link) => (
        <span key={link.id}>
          {" › "}
          <a href={detailHref("rules", link.id)}>{link.name}</a>
        </span>
      ))}
    </nav>
  );
}
