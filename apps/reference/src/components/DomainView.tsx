import { detailHref } from "../hooks/useHashRoute.js";
import type { DomainEntry } from "../shared/domains.js";
import { Row, SectionedProse, Sources } from "./parts.js";

const KIND_LABEL: Record<DomainEntry["kind"], string> = {
  domain: "Cleric domain",
  subdomain: "Cleric subdomain",
  druid: "Druid domain",
};

export function DomainView({ domain, section }: { domain: DomainEntry; section?: string }) {
  return (
    <>
      <p className="detail-sub">
        {KIND_LABEL[domain.kind]}
        {domain.druidKind ? ` · ${domain.druidKind}` : ""}
      </p>

      {domain.parents.length > 0 && (
        <div className="rows">
          <Row label="Subdomain of">
            {domain.parents.map((parent, i) => (
              <span key={parent.id}>
                {i > 0 && " or "}
                <a href={detailHref("domains", parent.id)}>{parent.name}</a>
              </span>
            ))}
          </Row>
        </div>
      )}

      <SectionedProse
        html={domain.html}
        sections={domain.powers.map((p) => ({ id: p.id, title: p.name }))}
        section={section}
        href={(id) => detailHref("domains", domain.id, id)}
      />
      <Sources sources={domain.sources} />
    </>
  );
}
