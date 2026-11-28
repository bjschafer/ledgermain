import { detailHref } from "../hooks/useHashRoute.js";
import { KIND_INFO, type ClassOptionEntry } from "../shared/classOptions.js";
import { Row, SectionedProse, Sources } from "./parts.js";

export function ClassOptionView({
  option,
  section,
}: {
  option: ClassOptionEntry;
  section?: string;
}) {
  return (
    <>
      <p className="detail-sub">{option.sub}</p>

      {(option.parents.length > 0 || option.details.length > 0) && (
        <div className="rows">
          {option.parents.length > 0 && (
            <Row label={KIND_INFO[option.kind].parentLabel ?? "Variant of"}>
              {option.parents.map((parent, i) => (
                <span key={parent.id}>
                  {i > 0 && " or "}
                  <a href={detailHref("class-options", parent.id)}>{parent.name}</a>
                </span>
              ))}
            </Row>
          )}
          {option.details.map((d) => (
            <Row key={d.label} label={d.label}>
              {d.value}
            </Row>
          ))}
        </div>
      )}

      <SectionedProse
        html={option.html}
        sections={option.sections}
        section={section}
        href={(id) => detailHref("class-options", option.id, id)}
      />
      <Sources sources={option.sources} />
    </>
  );
}
