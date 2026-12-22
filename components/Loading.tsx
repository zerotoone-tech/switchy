/** Shown until the page's script runs, so a blocked script never looks like a blank page. */
export function Loading() {
  return (
    <main className="center">
      <p className="hint">Loading…</p>
      <noscript>
        <p className="error">This page needs JavaScript turned on.</p>
      </noscript>
    </main>
  );
}
