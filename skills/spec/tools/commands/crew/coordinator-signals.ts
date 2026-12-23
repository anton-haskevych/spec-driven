import { handledChanges } from "../../crew/wait-state";
import { watchedSpecs } from "../../crew/wait-local";
import { restoredScope } from "../../crew/wait-scope";
import { readIfPresent } from "../../claims/atomic-file";
import { basename } from "node:path";
import type { Target } from "../../crew/coordinator";
import type { Recheck } from "../../crew/coordinator-process";
import { systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { crewFilesStamp } from "../../crew/file-stamps";
import { runWatcher, watchedNow, workerFacts } from "../../crew/watched-workers";
import { workerHosts } from "./worker-hosts";
import type { Grant } from "../../crew/run-authority";
import { parseRunFile } from "../../crew/run-state";
import { observations, type Watch } from "../../crew/wait-loop";
import { upkeepFor, watchProject } from "../../crew/wait-project";

const POLL_MS = 2000;

// Compared here, in the one coordinator process, so a quiet crew starts no check.
export function subscribe(target: Target, hint: (kind: Recheck) => void) {
  const { binding: { repository, checkout, generation }, path, spec, ids } = target;
  const text = readIfPresent(path) ?? "";
  const parsed = parseRunFile(text);
  const run = basename(path);
  const specs = spec ? new Set([spec]) : restoredScope(parsed, watchedSpecs(parsed), handledChanges(text, generation)).specs;
  const claude = parsed.launched.filter(({ id }) => !id.startsWith("codex-"));
  const codex = ids.filter(id => id.startsWith("codex-"));
  const deps = systemCrewDeps(workerHosts);
  const files = () => crewFilesStamp(repository, run, specs);
  const workers = () => {
    if (!claude.length) return "";
    try { return JSON.stringify([...workerFacts(watchedNow(deps, { repository, run, entries: claude }))]); }
    catch { return "unread"; }
  };
  // What another session or a check of ours stored about this project.
  const hub = upkeepFor(deps, checkout);
  const shared = () => (hub.ok ? String(hub.value.news()) : "");
  const poll = changePoller([[files, () => hint("project")], [shared, () => hint("project")], [workers, () => hint("worker")]]);
  const timer = setInterval(poll, POLL_MS);
  const signals = codex.length ? deps.hosts.codex.hint?.(codex, () => hint("worker")) : undefined;
  return { ready: signals?.ready, dispose() { clearInterval(timer); signals?.close(); if (hub.ok) hub.value.close(); } };
}

export function changePoller(sources: readonly (readonly [read: () => string, changed: () => void])[]) {
  const last = sources.map(([read]) => read());
  return () => sources.forEach(([read, changed], i) => {
    const now = read();
    if (now === last[i]) return;
    last[i] = now;
    changed();
  });
}

export async function checkRun(store: RunFileStore, text: string, grant: Grant, remote: boolean, observed: Watch["observed"], deps: CrewDeps) {
  const run = basename(store.path);
  const ids = parseRunFile(text).launched.map(entry => entry.id);
  const upkeep = upkeepFor(deps, grant.binding.checkout);
  try {
    const watch = watchProject(store, deps.runner, text, ids, upkeep, { ...grant.binding, run });
    watch.observed = observed;
    return await observations(runWatcher(deps, watch.watched!), watch).check({ worker: true, local: true, remote }, 0, true);
  } finally { if (upkeep.ok) upkeep.value.close(); }
}
