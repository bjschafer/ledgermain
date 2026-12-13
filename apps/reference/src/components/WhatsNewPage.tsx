import { CHANGELOG, formatEntryDate, groupByDate } from "../model/changelog.js";

const DAYS = groupByDate(CHANGELOG);

export function WhatsNewPage() {
  return (
    <article className="release-notes">
      <h1 className="detail-title">What&apos;s New</h1>
      <div className="prose">
        <p>Recent changes to Ledgermain Reference.</p>
        {DAYS.map((day) => (
          <section key={day.date}>
            <h2>
              <time dateTime={day.date}>{formatEntryDate(day.date)}</time>
            </h2>
            <ul>
              {day.entries.map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.title}:</strong> {entry.note}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </article>
  );
}
