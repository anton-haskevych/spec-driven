import { sharedRead } from "./monitor-batch";
import { advertisement } from "../../crew/wait-board";
import { digest, handledChanges } from "../../crew/wait-state";
import { restoredScope } from "../../crew/wait-scope";
import { readIfPresent } from "../../claims/atomic-file";
import { basename } from "node:path";
import type { Target } from "../../crew/coordinator";
import type { Recheck } from "../../crew/coordinator-process";
import { systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { crewFilesStamp } from "../../crew/file-stamps";
import { runWatcher, watchedNow, workerFacts } from "../../crew/watched-workers";
import { workerReaders } from "./worker-readers";
import type { Grant } from "../../crew/run-authority";
import { parseRunFile } from "../../crew/run-state";
import { observations } from "../../crew/wait-loop";
import { watchProject } from "../../crew/wait-project";
import { workerSignals } from "../../runtime/codex/worker-signals";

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

const POLL_MS = 2000;

// Compared here, in the one coordinator process, so a quiet crew starts no check.
export function subscribe(target: Target, hint: (kind: Recheck) => void) {
  const { binding: { repository, generation }, path, spec, ids } = target;
  const text = readIfPresent(path) ?? "";
  const parsed = parseRunFile(text);
  const run = basename(path);
  const specs = spec ? new Set([spec]) : restoredScope(parsed, handledChanges(text, generation)).specs;
  const claude = parsed.launched.filter(({ id }) => !id.startsWith("codex-"));
  const codex = ids.filter(id => id.startsWith("codex-"));
  const deps = systemCrewDeps(workerReaders);
  const files = () => crewFilesStamp(repository, run, specs);
  const workers = () => {
    if (!claude.length) return "";
    try { return JSON.stringify([...workerFacts(watchedNow(deps, { repository, run, entries: claude }))]); }
    catch { return "unread"; }
  };
  const poll = changePoller([[files, () => hint("project")], [workers, () => hint("worker")]]);
  const timer = setInterval(poll, POLL_MS);
  const signals = codex.length ? watchThreads(codex, () => hint("worker")) : undefined;
  return { ready: signals?.ready, dispose() { clearInterval(timer); signals?.close(); } };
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

export function checkRun(store: RunFileStore, text: string, grant: Grant, remote: boolean, observed: import("../../crew/wait-loop").Watch["observed"], deps: CrewDeps) {
  const run = basename(store.path);
  const ids = parseRunFile(text).launched.map(entry => entry.id);
  const watch = watchProject(store, deps.runner, deps.asyncRunner, text, ids, { ...grant.binding, run }, git => {
    if (!process.connected) return advertisement(git);
    const config = git.out(["config", "--null", "--list", "--includes"]);
    if (!config.ok) return advertisement(git);
    return sharedRead("origin:" + digest(config.value), () => advertisement(git));
  });
  watch.observed = observed;
  return observations(runWatcher(deps, watch.watched!), watch)({ worker: true, local: true, remote }, 0, true);
}
