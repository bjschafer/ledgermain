#!/usr/bin/env bun
/**
 * Git pre-push hook body (installed by `bun install` via `.githooks/`).
 *
 * CI deploys `main` only when it passes, so a red push blocks every deploy
 * until it's fixed. The commits being pushed to `main` must pass the same gates
 * CI runs, checked out into a throwaway worktree first: the working tree may
 * hold unstaged edits or another agent's work, and a green run there says
 * nothing about what was committed.
 *
 * Any other push goes straight through, a fork's own `main` included: CI runs
 * the same gates on the pull request, and nothing deploys from it.
 *
 * Escape hatches, for the one push that has to land anyway:
 * - LM_PUSH_ON_RED=1: push to a `main` whose latest CI run failed (the fix).
 * - LM_PREPUSH_PORT: dev-server port for the e2e runs (default 5190).
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";

const ZERO_SHA = /^0+$/;

/** The repository whose `main` deploys, by any remote URL form. */
const UPSTREAM = /[:/]bjschafer\/ledgermain(\.git)?\/?$/;

// Both front ends build on every shared package.
const SHARED_PATHS = [/^packages\//, /^package\.json$/, /^bun\.lock$/, /^\.bun-version$/];

const E2E_SUITES = [
  { script: "e2e", portVar: "LM_WEB_PORT", paths: [/^apps\/web\//, ...SHARED_PATHS] },
  { script: "e2e:ref", portVar: "LM_REF_PORT", paths: [/^apps\/reference\//, ...SHARED_PATHS] },
];

interface PushedRef {
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

function parsePushedRefs(stdin: string): PushedRef[] {
  return stdin
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [, localSha, remoteRef, remoteSha] = line.split(" ");
      return { localSha, remoteRef, remoteSha };
    })
    .filter((ref) => !ZERO_SHA.test(ref.localSha));
}

/** Null when the range can't be resolved locally (new branch, force push): treat everything as changed. */
async function changedPaths(ref: PushedRef): Promise<string[] | null> {
  if (ZERO_SHA.test(ref.remoteSha)) return null;
  const diff = await $`git diff --name-only ${ref.remoteSha} ${ref.localSha}`.nothrow().quiet();
  return diff.exitCode === 0 ? diff.text().split("\n").filter(Boolean) : null;
}

async function mainIsRed(): Promise<string | null> {
  const runs =
    await $`gh run list --branch main --workflow CI --limit 1 --json status,conclusion,headSha,url`
      .nothrow()
      .quiet();
  if (runs.exitCode !== 0) {
    console.warn("[pre-push] couldn't read CI status with gh; skipping the red-main check.");
    return null;
  }
  const [latest] = JSON.parse(runs.text()) as {
    status: string;
    conclusion: string;
    headSha: string;
    url: string;
  }[];
  if (latest?.status === "completed" && latest.conclusion === "failure") {
    return `${latest.headSha.slice(0, 8)} ${latest.url}`;
  }
  return null;
}

async function run(cwd: string, label: string, cmd: string[], env: Record<string, string> = {}) {
  console.log(`[pre-push] ${label}`);
  const proc = Bun.spawn(cmd, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "inherit", "inherit"],
  });
  if ((await proc.exited) !== 0) throw new Error(`${label} failed`);
}

// Git passes the remote's name and URL as arguments.
const remoteUrl = process.argv[3] ?? "";
const refs = parsePushedRefs(await Bun.stdin.text()).filter(
  (ref) => ref.remoteRef === "refs/heads/main" && UPSTREAM.test(remoteUrl),
);
if (refs.length === 0) process.exit(0);

if (process.env.LM_PUSH_ON_RED !== "1") {
  const red = await mainIsRed();
  if (red) {
    console.error(
      `[pre-push] CI on main is red (${red}). Fix main before stacking more on it; ` +
        "if this push is that fix, rerun with LM_PUSH_ON_RED=1.",
    );
    process.exit(1);
  }
}

const top = (await $`git rev-parse --show-toplevel`.text()).trim();

// Ctrl-C on a push skips `finally`; don't leave a worktree registered behind.
let activeDir: string | null = null;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (activeDir) Bun.spawnSync(["git", "-C", top, "worktree", "remove", "--force", activeDir]);
    process.exit(130);
  });
}

for (const sha of new Set(refs.map((ref) => ref.localSha))) {
  const paths = await Promise.all(refs.filter((ref) => ref.localSha === sha).map(changedPaths));
  const suites = E2E_SUITES.filter((suite) =>
    paths.some((p) => p === null || p.some((path) => suite.paths.some((re) => re.test(path)))),
  );

  const dir = mkdtempSync(join(tmpdir(), "lm-prepush-"));
  await $`git -C ${top} worktree add --detach --quiet ${dir} ${sha}`;
  activeDir = dir;
  try {
    await run(dir, "install", ["bun", "install", "--frozen-lockfile"]);
    await run(dir, "typecheck", ["bun", "run", "typecheck"]);
    await run(dir, "lint", ["bun", "run", "lint"]);
    await run(dir, "fmt:check", ["bun", "run", "fmt:check"]);
    await run(dir, "knip", ["bun", "run", "knip"]);
    await run(dir, "unit tests", ["bun", "run", "test"]);
    for (const { script, portVar } of suites) {
      // CI=1 so Playwright boots a server from this worktree instead of reusing
      // whatever already listens on the port.
      await run(dir, script, ["bun", "run", script], {
        CI: "1",
        [portVar]: process.env.LM_PREPUSH_PORT ?? "5190",
      });
    }
    if (suites.length === 0) {
      console.log("[pre-push] e2e skipped: no front end or shared package changed");
    }
  } catch (err) {
    console.error(`[pre-push] ${(err as Error).message} for ${sha.slice(0, 8)}; push refused.`);
    process.exitCode = 1;
  } finally {
    await $`git -C ${top} worktree remove --force ${dir}`.nothrow().quiet();
    activeDir = null;
  }
  if (process.exitCode) break;
}
