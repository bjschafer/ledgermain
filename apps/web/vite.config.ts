import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Short SHA of the build, baked in as `__APP_VERSION__` and attached to in-app
 * feedback submissions — it's the one field that says whether a report is
 * against current code or a stale cached bundle. Workers Builds sets
 * `WORKERS_CI_COMMIT_SHA`; locally we ask git; if neither answers (a tarball
 * build, say) "unknown" is honest and harmless.
 */
function appVersion(): string {
  const ci = process.env.WORKERS_CI_COMMIT_SHA;
  if (ci) return ci.slice(0, 7);
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

/**
 * Vite/workspace-TS gotcha: `@pf1/engine` and `@pf1/schema` publish raw `.ts`
 * via their `exports` field. We alias the bare specifiers to their `src/index.ts`
 * so Vite transpiles them as source; their internal `./foo.js` imports resolve to
 * the sibling `.ts` (Vite's resolver falls back `.js` -> `.ts`). `@pf1/data-pipeline`
 * is intentionally NOT aliased: it is Node-fs based and never imported in the
 * browser — the app loads RefData over `fetch` instead (see src/refdata/loader.ts).
 */
const pkg = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const webPort = Number(process.env.LM_WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  // Pin the port so the origin (and thus the IndexedDB store) is stable across
  // restarts. strictPort fails loudly if 5173 is taken instead of silently
  // moving to 5174 (which would look like an empty app — different origin).
  // LM_WEB_PORT lets parallel worktrees run their own server and e2e suite.
  server: { port: webPort, strictPort: true },
  preview: { port: webPort, strictPort: true },
  resolve: {
    alias: {
      "@pf1/engine": pkg("../../packages/engine/src/index.ts"),
      "@pf1/schema": pkg("../../packages/schema/src/index.ts"),
    },
  },
  build: {
    target: "es2022",
  },
});
