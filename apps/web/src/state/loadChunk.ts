/**
 * A deploy renames every hashed chunk and removes the old files, so a tab
 * opened before it fails the first time it asks for a chunk it hasn't loaded
 * yet (Build, Settings, Print, the importer). Reloading picks up the new build.
 *
 * At most one reload per build: if the page that comes back is still the build
 * that failed, the failure is real and goes to the error boundary. A server
 * that doesn't answer at all means the network is down, where a reload would
 * trade the sheet for the browser's offline page, so that is rethrown too.
 */

const RELOADED_FROM = "lm:chunkReloadFrom";

const noFlush = () => Promise.resolve();
let flushBeforeReload: () => Promise<void> = noFlush;

/** Lets the autosave write an edit still sitting in its debounce before the page goes. */
export function setFlushBeforeReload(flush: () => Promise<void>): () => void {
  flushBeforeReload = flush;
  return () => {
    if (flushBeforeReload === flush) flushBeforeReload = noFlush;
  };
}

/** Wrap a dynamic `import()`: a chunk a newer deploy removed reloads the page instead of throwing. */
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (!(await reloadIntoNewBuild())) throw err;
    // Never settles: the page is going away, and the Suspense fallback holds until it does.
    return new Promise<T>(() => {});
  }
}

async function reloadIntoNewBuild(): Promise<boolean> {
  const build = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "unknown";
  if (sessionStorage.getItem(RELOADED_FROM) === build) return false;
  try {
    const res = await fetch(import.meta.env.BASE_URL, { method: "HEAD", cache: "no-store" });
    if (!res.ok) return false;
  } catch {
    return false;
  }
  sessionStorage.setItem(RELOADED_FROM, build);
  await flushBeforeReload();
  window.location.reload();
  return true;
}
