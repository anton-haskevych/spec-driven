import { expect } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceEntryRequest, runWorkspaceEntry } from "../runtime/codex/workspace-entry";
import { liveSession } from "./factories";
import type { WorkingCopy } from "./git-repo";

interface Pair extends Pick<WorkingCopy, "git"> {
  cwd: string;
  home: string;
  bin: string;
}

interface Installed {
  workspace(runtime: "claude" | "codex", request: WorkspaceEntryRequest["operation"]): ReturnType<typeof runWorkspaceEntry>;
  registry: string;
}

async function resumeDuringPrune(pair: Pair, installed: Installed, operation: WorkspaceEntryRequest["operation"]) {
  const shim = join(pair.bin, "git");
  const source = join(pair.home, "resumed");
  const executable = Bun.which("git");
  if (!executable) throw Error("missing fixture git");
  const procStart = "Thu Oct  1 22:53:33 2026";
  writeFileSync(source, JSON.stringify(liveSession({ sessionId: "namesake", cwd: operation.path, pid: process.pid, procStart })));
  writeFileSync(shim, `#!/bin/sh
set -e
"${executable}" "$@"
if [ "$1" = ls-remote ] && [ "$2" = --symref ] && [ "$6" = 'refs/spec-claims/*' ]; then
  cp "${source}" "${installed.registry}"
fi
`, { mode: 0o755 });
  try {
    const result = await installed.workspace("codex", operation);
    expect(existsSync(installed.registry)).toBeTrue();
    expect(result).toEqual({ ok: false, reason: "session occupies this workspace" });
    expect(existsSync(operation.path)).toBeTrue();
    expect(pair.git("rev-parse", operation.branch)).toBe(operation.head);
  } finally {
    rmSync(shim);
    rmSync(installed.registry, { force: true });
  }
}

export async function checkWorkspacePair(pair: Pair, installed: Installed, generation: string) {
  const { cwd, home, git } = pair;
  const root = join(home, "trees");
  const path = join(root, "checkout");
  const branch = "feat/checkout";
  const head = git("rev-parse", "HEAD");
  const url = git("remote", "get-url", "origin");
  mkdirSync(root);
  mkdirSync(join(cwd, ".git/spec-driven"), { recursive: true });
  writeFileSync(join(cwd, ".git/spec-driven/local.md"), "---\nworktrees:\n  root: " + JSON.stringify(root) + "\n---\n");
  const create = { action: "create", generation, path, branch, head, base: { branch: "main", url, head } } as const;
  expect((await installed.workspace("codex", { ...create, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect(existsSync(path)).toBeFalse();
  expect(await installed.workspace("claude", create)).toEqual({ ok: true, value: path });
  if (process.platform !== "linux") {
    expect(await installed.workspace("codex", { ...create, action: "reuse" }))
      .toEqual({ ok: false, reason: "session start directory unknown" });
  }
  rmSync(installed.registry);
  expect(await installed.workspace("codex", { ...create, action: "reuse" })).toEqual({ ok: true, value: path });
  git("-C", path, "commit", "--allow-empty", "-qm", "published work");
  git("-C", path, "push", "-q", "origin", "HEAD:main");
  const tip = git("-C", path, "rev-parse", "HEAD");
  const prune = { ...create, action: "prune", evidence: "in origin/main", head: tip, base: { ...create.base, head: tip } } as const;
  await resumeDuringPrune(pair, installed, prune);
  expect(await installed.workspace("codex", prune)).toEqual({ ok: true, value: { path, branch } });
  expect(existsSync(path)).toBeFalse();
  expect(git("branch", "--list", branch)).toBe("");
}
