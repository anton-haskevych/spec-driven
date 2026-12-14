import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readHolder } from "../../claims/remote";
import { sameHolder } from "../../claims/remote-payload";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import { gitAt, gitCommonDir } from "../../core/git";
import { systemRunner } from "../../core/run";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { managedClaude } from "../claude/managed";
import { sameSession } from "../identity";
import { decisionWriter } from "./board-decision";
import { inspectCandidate } from "./candidate";
import type { InstalledSelection } from "./installed-selection";
import { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";
import type { PairedBoardDeps } from "./paired-board";

export const systemBoardWriter: PairedBoardDeps = {
  runner: systemRunner, env: process.env, readers: managedReaders,
  readClaudeInitiator: () => managedClaude({
    runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
  }, true),
};
const changed = { ok: false, reason: "cannot confirm the current project and installed board writer" } as const;

export async function bindBoardWriter(input: InstalledSelection, skills: string[], deps: PairedBoardDeps) {
  const { cwd, revision, executionPath } = input;
  const expectedOwn = structuredClone(input.expectedOwn);
  const selection = { cwd, revision, executionPath, expectedOwn, read: input.read.bind(input) };
  const discover = () => decisionWriter(selection, deps.catalogs?.());
  const selected = await discover();
  if (!selected.ok) return selected;
  const pair = selected.value;
  if (pair.runtime === "codex" && !skills.some(skill => executionPath === join(pair.codexRoot, "skills", skill, "SKILL.md"))) return changed;
  const native = await deps.readers(cwd, pair.runtime);
  if (!native.ok) return native;
  const { common } = native.value;
  const holder = structuredClone(native.value.holder);
  const initialClaudeProcesses = structuredClone(native.value.initialClaudeProcesses);
  const git = gitAt(cwd, deps.runner);
  const current = () => {
    const dir = gitCommonDir(git);
    return dir.ok && dir.value === common && sameSession(native.value.own, pair.own)
      && sameHolder(native.value.holder, holder) && sameHolder(readHolder(git, hostname()), holder);
  };
  if (!current()) return changed;
  const installations = installedPair(pair);
  if (!installations.ok) return installations;
  const bound: ManagedBoardDeps = {
    runner: deps.runner, env: deps.env, readClaudeInitiator: deps.readClaudeInitiator, now: () => new Date(),
    own: pair.own, holder, installations: installations.value, inspectCandidate,
    async refreshSessions() {
      const workspace = await native.value.refreshWorkspace();
      if (!workspace.ok || !isDeepStrictEqual(initialClaudeProcesses, workspace.value.claudeProcesses)) return changed;
      const fresh = await discover();
      return fresh.ok && isDeepStrictEqual(pair, fresh.value) && isDeepStrictEqual(fresh.observed, selected.observed) && current()
        ? { ok: true, value: workspace.value.snapshot } : changed;
    },
  };
  return { ok: true, scope: { ...pair, common, holder, executionPath }, bound, git, read: selected.read } as const;
}
