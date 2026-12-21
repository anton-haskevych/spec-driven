import { retryDue } from "../../crew/decisions";
import { capacityTurns } from "../../crew/slot-recheck";
import { basename } from "node:path";
import { checkRun } from "./coordinator-signals";
import { withPassWriters } from "../../workspaces/pass-writer";
import { hostname } from "node:os";
import { realpathSync } from "node:fs";
import { readIfPresent } from "../../claims/atomic-file";
import { scheduleCrew } from "./tick";
import { executionDeps } from "./runtime";
import { claudeCrew } from "../../runtime/claude/crew";
import { legacyEffect } from "../../runtime/legacy-writer";
import { runIdentity } from "../../crew/background-admission";
import { activeGrant, pendingPause, storedGrant, witnessed } from "../../crew/run-authority";
import { machineDirectory, machineIndex } from "../../crew/machine-index";
import { parseRunFile } from "../../crew/run-state";
import { runFileStore } from "../../crew/deps";
import { withScheduledHost } from "../../runtime/codex/scheduled-crew";
import { type CandidateAssets, inspectCandidate } from "../../runtime/codex/candidate";
import { loadWorkspaces } from "../../workspaces/list";
import { gitAt } from "../../core/git";

interface Wake {
  remote: boolean;
  trigger: string | undefined;
}

export async function scheduledTick(pkg: CandidateAssets, path: string, id: string, current: () => boolean, { remote, trigger }: Wake) {
  const text = readIfPresent(path);
  const grant = text && storedGrant(text);
  if (!text || !grant || grant.id !== id || !witnessed(path, text)) return;
  const { binding } = grant;
  const { checkout, runtime } = binding;
  const { spec, overseer } = parseRunFile(text);
  if (!overseer || !activeGrant(text, binding) || binding.revision !== pkg.revision || !current()) return;
  const deps = executionDeps();
  const trees = loadWorkspaces(gitAt(checkout, deps.runner));
  if (!trees.ok || !trees.value.some(tree => tree.isMain && tree.path === checkout)) return;
  const selected = runFileStore(checkout, deps.runner, spec);
  if (!selected.ok || selected.value.path !== path || realpathSync(path) !== path || selected.value.read() !== text) return;
  const store = selected.value;
  const authorized = (value: string) => {
    const index = machineIndex(machineDirectory());
    const run = runIdentity(store, value, hostname());
    return !!run && !!index && current() && index.machine === hostname() && index.repositories.includes(run.repository)
      && !pendingPause(store, value) && activeGrant(value, { ...binding, machine: index.machine, generation: run.generation,
        epoch: index.epoch, runtime: run.owner.session.source.runtime, repository: run.repository })?.id === id;
  };
  const timer = trigger === "timer" || remote;
  const waiter = trigger === "capacity" && grant.version === 2 ? capacityTurns(machineDirectory()).get(id) : undefined;
  const queued = waiter && waiter.generation === binding.generation && waiter.repository === binding.repository && waiter.run === basename(path);
  if (grant.stage === "watch" || (grant.stage === "routine" && !queued && !(timer && retryDue(text)))) {
    const reason = await checkRun(store, text, grant, remote);
    if (!reason || (reason.kind === "unavailable" && (grant.version === 1 || !timer)) || store.read() !== text || !current()) return;
  }
  const pass = async () => {
    const sessions = deps.liveSessions();
    if (!sessions.ok || (grant.version === 1 && sessions.value.some(s => s.sessionId === overseer && s.status === "busy")) || !authorized(text)) return;
    deps.pass = { grant, authorized, currentPackage: () => {
      const live = inspectCandidate(pkg.root);
      return live.ok && live.value.revision === pkg.revision;
    } };
    await withPassWriters(binding.repository, spec ?? "run.md:board", () => legacyEffect(checkout, deps.runner, async () => {
      if (store.read() !== text || !authorized(text) || !witnessed(path, text)) return;
      return scheduleCrew(checkout, spec ? ["--spec", spec] : [], deps);
    }));
  };
  if (runtime === "codex" && overseer.startsWith("codex-"))
    return withScheduledHost(pkg, grant, overseer.slice(6), pass);
  if (runtime === "claude" && !overseer.startsWith("codex-")) {
    deps.scheduledRuntime = claudeCrew(deps.runner, deps.env, deps.claudeHome, deps.asyncRunner);
    return pass();
  }
}
