import { sharedRead } from "./monitor-batch";
import { advertisement } from "../../crew/wait-board";
import { digest, handledChanges } from "../../crew/wait-state";
import { restoredScope } from "../../crew/wait-scope";
import { readIfPresent } from "../../claims/atomic-file";
import { basename } from "node:path";
import { systemAsyncRunner, systemRunner } from "../../core/run";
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

let stream: ReturnType<typeof workerSignals> | undefined;
function watchThreads(ids: string[], wake: () => void) {
  const active = stream ?? workerSignals(ids, wake);
  const remove = stream ? active.subscribe(ids, wake) : active.remove;
  stream = active;
  return { ready: active.ready, close() {
    remove();
    if (stream === active && active.empty()) {
      active.close();
      stream = undefined;
    }
  } };
}

export function subscribe(target: Target, hint: (kind: Recheck) => void) {
  const { binding, path, spec, ids, home } = target;
  const text = readIfPresent(path) ?? "";
  const specs = spec ? new Set([spec]) : restoredScope(parseRunFile(text), handledChanges(text, binding.generation)).specs;
  const local = repositorySignals(binding.repository, basename(path), specs)(() => hint("project"));
  const wake = () => hint("worker");
  const signals = binding.runtime === "codex" && ids.length ? watchThreads(ids, wake) : undefined;
  const stop = signals?.close ?? (binding.runtime === "claude" && home && ids.length ? jobSignals(home, ids, wake) : undefined);
  return { ready: signals?.ready, dispose() { local(); stop?.(); } };
}

async function sampleWorkers(grant: Grant, ids: string[], run: string) {
  const { runtime, repository, generation } = grant.binding;
  if (!ids.length) return { ok: true as const, value: [] };
  if (runtime === "claude") {
    const home = defaultClaudeHome();
    const index = machineIndex(machineDirectory());
    if (!index || index.epoch !== grant.binding.epoch || index.claudeHome !== home)
      return { ok: false as const, reason: "Unverified job inventory" };
    const raw = await sharedRead("jobs:" + index.revision, () => JSON.stringify(jobInventory(home, index.claudeHome, systemRunner)));
    const jobs: ReturnType<typeof jobInventory> = JSON.parse(raw);
    if (!jobs.ok) return jobs;
    return { ok: true as const, value: jobs.value.filter(job => job.id && ids.includes(job.id)) };
  }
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
  const watch = watchProject(store, systemRunner, systemAsyncRunner, text, ids, { ...grant.binding, run }, git => {
    if (!process.connected) return advertisement(git);
    const config = git.out(["config", "--null", "--list", "--includes"]);
    if (!config.ok) return advertisement(git);
    return sharedRead("origin:" + digest(config.value), () => advertisement(git));
  });
  watch.observed = observed;
  return observations(ids, () => sampleWorkers(grant, ids, run), watch)(true, remote, true);
}
