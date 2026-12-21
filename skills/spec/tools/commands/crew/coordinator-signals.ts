import { handledChanges } from "../../crew/wait-state";
import { restoredScope } from "../../crew/wait-scope";
import { readIfPresent } from "../../claims/atomic-file";
import { basename } from "node:path";
import { systemRunner } from "../../core/run";
import type { Target } from "../../crew/coordinator";
import type { Recheck } from "../../crew/coordinator-process";
import type { RunFileStore } from "../../crew/deps";
import { machineDirectory, machineIndex } from "../../crew/machine-index";
import { readReservations } from "../../crew/machine-participants";
import type { Grant } from "../../crew/run-authority";
import { parseRunFile } from "../../crew/run-state";
import { observations } from "../../crew/wait-loop";
import { watchProject } from "../../crew/wait-project";
import { repositorySignals } from "../../crew/wait-signals";
import { jobInventory } from "../../runtime/claude/job-inventory";
import { jobSignals } from "../../runtime/claude/job-signals";
import { connectCrew } from "../../runtime/codex/ordinary-crew";
import { observeWorkers, workerSignals } from "../../runtime/codex/worker-signals";
import { defaultClaudeHome } from "../../sessions/live";

export function subscribe(target: Target, hint: (kind: Recheck) => void) {
  const { binding, path, spec, ids, home } = target;
  const text = readIfPresent(path) ?? "";
  const specs = spec ? new Set([spec]) : restoredScope(parseRunFile(text), handledChanges(text, binding.generation)).specs;
  const local = repositorySignals(binding.repository, basename(path), specs)(() => hint("project"));
  const wake = () => hint("worker");
  const signals = binding.runtime === "codex" ? workerSignals(ids, wake) : undefined;
  const stop = signals?.close ?? (home ? jobSignals(home, ids, wake) : undefined);
  return { ready: signals?.ready, dispose() { local(); stop?.(); } };
}

async function sampleWorkers(grant: Grant, ids: string[], run: string) {
  const { runtime, repository, generation } = grant.binding;
  if (runtime === "claude")
    return jobInventory(defaultClaudeHome(), machineIndex(machineDirectory())?.claudeHome, systemRunner);
  const result = await connectCrew();
  if (!result.ok) return result;
  const rpc = result.value;
  try {
    return await observeWorkers(rpc, ids, () => (readReservations(repository) ?? []).flatMap(row => {
      if (row.state !== "owned") return [];
      const r = row.handle.reservation;
      return r.run === run && r.generation === generation && r.source.runtime === runtime ? [row.handle] : [];
    }));
  } finally { rpc.close(); }
}

export function checkRun(store: RunFileStore, text: string, grant: Grant, remote: boolean, observed: import("../../crew/wait-loop").Watch["observed"]) {
  const run = basename(store.path);
  const ids = parseRunFile(text).launched.map(entry => entry.id);
  const watch = watchProject(store, systemRunner, text, ids, { ...grant.binding, run });
  watch.observed = observed;
  return observations(ids, () => sampleWorkers(grant, ids, run), watch)(true, remote, true);
}
