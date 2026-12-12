import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { sameSession } from "../identity";
import { transitionDrained, type DrainedApproval, type DrainedRequest } from "../writer-drained";
import { inspectCandidate } from "./candidate";
import { completedHandoff } from "./completed-handoff";
import { observedWriter, type InstalledSelection, type InstalledSelectionDeps } from "./installed-selection";
import { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";

interface Dependencies {
  runner: Runner;
  readers: typeof managedReaders;
  catalogs?(): InstalledSelectionDeps;
}

const unavailable = { ok: false, reason: "Verify both installed packages and the active recovery session." } as const;

export async function runDrainedTransition(input: InstalledSelection, request: DrainedRequest,
  authorize: (scope: DrainedApproval) => Promise<Result<true>>,
  deps: Dependencies = { runner: systemRunner, readers: managedReaders }): Promise<Result<string | true>> {
  try {
    if (typeof authorize !== "function") return unavailable;
    const { cwd, executionPath, revision } = input;
    const expectedOwn = structuredClone(input.expectedOwn);
    const selection = { cwd, executionPath, revision, expectedOwn, read: input.read.bind(input) };
    let pinned: unknown;
    return await transitionDrained(request, {
      runner: deps.runner, inspectCandidate, authorize,
      handoff: (scope, previous, history) => completedHandoff({ ...scope, runner: deps.runner, previous }, history),
      async observe() {
        const selected = await observedWriter(selection, deps.catalogs?.());
        if (!selected.ok) return unavailable;
        const pair = selected.value;
        if (pair.runtime === "codex" && executionPath !== join(pair.codexRoot, "skills/spec/SKILL.md")) return unavailable;
        const current = installedPair(pair);
        const native = await deps.readers(cwd, pair.runtime);
        if (!current.ok || !native.ok || !sameSession(native.value.own, expectedOwn)) return unavailable;
        const { holder, common, initialClaudeProcesses } = native.value;
        const workspace = await native.value.refreshWorkspace();
        if (!workspace.ok || !isDeepStrictEqual(initialClaudeProcesses, workspace.value.claudeProcesses)) return unavailable;
        const identity = { observed: selected.observed, processes: initialClaudeProcesses };
        pinned ??= structuredClone(identity);
        if (!isDeepStrictEqual(pinned, identity)) return unavailable;
        const { snapshot, startDirs } = workspace.value;
        const actor = { cwd, common, own: pair.own, holder, executionPath, selectionId: pair.selectionId, installations: current.value };
        return { ok: true, value: { actor, snapshot, startDirs } };
      },
    });
  } catch { return unavailable; }
}
