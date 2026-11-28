export function WhatsNewPage() {
  return (
    <article className="release-notes">
      <h1 className="detail-title">What&apos;s New</h1>
      <div className="prose">
        <p>Recent changes to Ledgermain Reference.</p>

        <section>
          <h2>
            <time dateTime="2026-11-28">November 28, 2026</time>
          </h2>
          <ul>
            <li>
              <strong>Class options:</strong> Look up domains, bloodlines, mysteries, hexes, rage
              powers, and more. Choose Class Options to browse by kind, or search for a named power
              to jump straight to its text.
            </li>
            <li>
              <strong>Feat types:</strong> Choose Feats, then narrow the list to Combat, Teamwork,
              Style, Metamagic, and other feat types.
            </li>
            <li>
              <strong>More search results:</strong> Use Show more to keep browsing past the first 50
              results. The longer list stays in place when you open a result and come back.
            </li>
          </ul>
        </section>

        <section>
          <h2>
            <time dateTime="2026-11-26">November 26, 2026</time>
          </h2>
          <ul>
            <li>
              <strong>Readable links:</strong> Rules, spells, feats, and gear have URLs based on
              their names. If an older bookmark no longer opens, find the entry again in Search.
            </li>
            <li>
              <strong>Spell class names:</strong> Spell entries show the full class names next to
              their spell levels, including unchained classes.
            </li>
          </ul>
        </section>

        <section>
          <h2>
            <time dateTime="2026-11-23">November 23, 2026</time>
          </h2>
          <ul>
            <li>
              <strong>Game rules:</strong> Browse chapters from <a href="#/rules">Rules</a> or the
              Search home page. Searching for a topic like “Use a Scroll” can take you straight to
              the relevant paragraph.
            </li>
            <li>
              <strong>Easier search navigation:</strong> Press Enter in the search box to focus the
              first result. Your query and filters are still there when you return from an entry.
            </li>
            <li>
              <strong>Feedback:</strong> Use Send feedback in the footer to report a problem or
              suggest a lookup improvement without leaving Reference.
            </li>
          </ul>
        </section>
      </div>
    </article>
  );
}
