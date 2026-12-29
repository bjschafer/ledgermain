/**
 * Copy the vendored normalized RefData JSON into the app's `public/data/` so the
 * browser can `fetch` it at runtime. The source of truth stays in
 * `packages/data-pipeline/data/`; this copy is gitignored. Runs via predev/prebuild.
 *
 * Also copies the repo-root `OGL.txt` and `NOTICE.md` into `public/` so that the
 * deployed app can serve the Open Game License and the mixed-license notice at
 * runtime (REQUIRED by OGL Sec. 10 whenever Open Game Content is distributed, and
 * by Paizo's Community Use Policy for attribution).
 *
 * This copy step and `src/refdata/loader.ts` are the only two places that know
 * where the data lives.
 */
import { basename, dirname, join } from "node:path";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../../..");
const src = join(repoRoot, "packages/data-pipeline/data");
const dest = join(here, "../public/data");
const publicDir = join(here, "../public");

// The bestiary (13.8 MB) and the rules text are content the sheet never asks
// for: only the reference site reads them, and that builds its own index
// straight from the package. Shipping them here would cost every player a
// download for content they can't reach.
const REFERENCE_ONLY = ["monsters.json", "monster-templates.json", "rules.json"];

mkdirSync(dest, { recursive: true });
cpSync(src, dest, {
  recursive: true,
  filter: (from) => !REFERENCE_ONLY.includes(basename(from)),
});
// An earlier build may have left them behind; this copy is not a clean slate.
for (const file of REFERENCE_ONLY) rmSync(join(dest, file), { force: true });

// The loader weights its loading bar by these byte lengths, so they must
// measure the files exactly as served: the vendored copies, after oxfmt.
const metaPath = join(dest, "meta.json");
const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { hashes: Record<string, string> };
const sizes = Object.fromEntries(
  Object.keys(meta.hashes)
    .filter((file) => !REFERENCE_ONLY.includes(file))
    .map((file) => [file, statSync(join(dest, file)).size]),
);
writeFileSync(metaPath, JSON.stringify({ ...meta, sizes }));

// Ship the data and font licenses + NOTICE so the deployed app is compliant.
for (const file of ["OGL.txt", "OFL.txt", "NOTICE.md", "LICENSE"]) {
  copyFileSync(join(repoRoot, file), join(publicDir, file));
}

console.log(`[copy-refdata] ${src} -> ${dest}`);
console.log(`[copy-refdata] also copied OGL.txt, OFL.txt, NOTICE.md, LICENSE -> ${publicDir}`);
