/**
 * The Build tab's "Character review" panel (#248): one actionable list of
 * everything outstanding, grouped into problems, outstanding decisions, and
 * optional or table-dependent reminders. The pure model layer is
 * `model/buildReview.ts` — this file is only presentation and navigation.
 *
 * Clicking an entry jumps the way the rail does (the same scroll machinery,
 * so the active-section pinning comes along), opens whatever was collapsed in
 * the way, preselects the right caster class where the target is a multiclass
 * picker, and lands focus on the named control. Entries targeting Play (spell
 * preparation) route through the app-level jump instead, because the spells
 * live on the other tab.
 */
import { useMemo, useRef } from "react";

import { buildReview, type ReviewEntry, type ReviewKind } from "../../model/buildReview.js";
import { buildReviewCaster, focusReviewTarget } from "../../state/reviewFocus.js";
import { requestJump } from "../../state/navigation.js";
import { useActiveSection } from "../../state/useActiveSection.js";
import { Panel } from "./Panel.js";
import { ClipboardCheckIcon } from "../icons.js";
import type { BuilderProps } from "./types.js";

const GROUP_ORDER: readonly ReviewKind[] = ["problem", "decision", "reminder"];

const GROUP_LABEL: Record<ReviewKind, string> = {
  problem: "Problems",
  decision: "Outstanding decisions",
  reminder: "Optional and table-dependent",
};

function ReviewRow({ entry, onGo }: { entry: ReviewEntry; onGo: (entry: ReviewEntry) => void }) {
  return (
    <li className="review-row">
      <span className={`review-kind review-kind--${entry.kind}`} aria-hidden="true" />
      <div className="review-row-main">
        <div className="review-title">{entry.title}</div>
        <div className="review-detail">{entry.detail}</div>
      </div>
      <button
        type="button"
        className="btn-ghost review-go"
        onClick={() => onGo(entry)}
        aria-label={`Go to ${entry.title}`}
      >
        Go
      </button>
    </li>
  );
}

export function BuildReviewPanel({
  doc,
  refData,
  onActiveSection,
}: Pick<BuilderProps, "doc" | "refData"> & { onActiveSection: (sectionId: string) => void }) {
  const review = useMemo(() => buildReview(doc, refData), [doc, refData]);
  // Same scroll-spy the rail uses, so a review jump and a rail jump agree
  // about where the reader landed. This panel isn't a rail, so the ref it
  // hands over never has sticky chrome to measure; `jumpTo`'s scroll still
  // reads the live one.
  const navRef = useRef<HTMLElement | null>(null);
  const { jumpTo } = useActiveSection(navRef, []);
  const groups = useMemo(
    () =>
      GROUP_ORDER.map((kind) => ({
        kind,
        entries: review.filter((e) => e.kind === kind),
      })).filter((g) => g.entries.length > 0),
    [review],
  );

  const problems = review.filter((e) => e.kind === "problem").length;
  const decisions = review.filter((e) => e.kind === "decision").length;

  const go = (entry: ReviewEntry) => {
    if (entry.target.section.startsWith("play-")) {
      requestJump({ mode: "play", section: entry.target.section });
      return;
    }
    // Select the right caster class BEFORE the jump renders it, so the landed
    // section is already showing the class the entry named.
    if (entry.target.casterClass) buildReviewCaster(entry.target.casterClass);
    jumpTo(entry.target.section);
    onActiveSection(entry.target.section);
    focusReviewTarget(entry.target);
  };

  return (
    <Panel
      title="Character review"
      icon={<ClipboardCheckIcon />}
      storageKey="panel:BuildReview"
      resizable={false}
      right={
        problems + decisions > 0 ? (
          <span className="hint review-count">
            {problems > 0 ? (
              <b className="review-count-problems">
                {problems} problem{problems === 1 ? "" : "s"}
              </b>
            ) : null}
            {problems > 0 && decisions > 0 ? " · " : ""}
            {decisions > 0 ? <>{decisions} to pick</> : null}
          </span>
        ) : (
          <span className="hint review-count-clear">all set</span>
        )
      }
    >
      {groups.length === 0 ? (
        <p className="review-clear">
          Nothing outstanding. Every budget is spent, every required choice is made and every
          prerequisite still holds.
        </p>
      ) : (
        <div className="review-groups">
          {groups.map(({ kind, entries }) => (
            <section key={kind} className={`review-group review-group--${kind}`}>
              <h3 className="review-group-head">{GROUP_LABEL[kind]}</h3>
              <ul className="review-list">
                {entries.map((entry, i) => (
                  <ReviewRow key={`${entry.title}-${i}`} entry={entry} onGo={go} />
                ))}
              </ul>
            </section>
          ))}
          <p className="hint review-footnote">
            Nothing here removes a pick or blocks play. Optional and table-dependent items are
            listed last on purpose: they never count toward a badge.
          </p>
        </div>
      )}
    </Panel>
  );
}
