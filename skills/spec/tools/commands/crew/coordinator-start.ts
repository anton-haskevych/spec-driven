import { workerHosts } from "./worker-hosts";
import { join } from "node:path";
import { callerContext } from "../../runtime/caller-context";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { localEnrollment } from "../../crew/background-enrollment";
import { prepareMachine } from "../../crew/machine-index";
import { runIdentity } from "../../crew/background-admission";
import { ensureCoordinator } from "../../crew/coordinator-process";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { controllerProblem, withControl } from "../../crew/controller";
import { activeGrant, issueGrant, pauseIdentity, pendingPause, storedGrant, witnessed } from "../../crew/run-authority";
import { changeIfUnchanged } from "../../claims/atomic-file";

const off = "Automatic starts are off. Current workers can finish. Check the original crew and package before retrying.";
const recovered = "Scheduling was interrupted. The coordinator restarted and will recheck outstanding work. ";

export function coordinatorEnv() {
  const keep = ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "TZ", "SSH_AUTH_SOCK", "CLAUDE_CONFIG_DIR", "SPEC_HUB",
    "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME",
    "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "NO_PROXY", "ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"];
  return Object.fromEntries(keep.flatMap(name => process.env[name] ? [[name, process.env[name]]] : []));
}

export async function prepareCoordinator(root: string, spec: string | undefined, token: string) {
  const deps = systemCrewDeps(workerHosts);
  const selected = runFileStore(root, deps.runner, spec);
  if (!selected.ok || !deps.machine) return;
  const store = selected.value;
  const text = store.read();
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  const caller = callerContext();
  if (!text || controllerProblem(text, deps, token) || controllerToken(text) !== token
    || parseRunFile(text).state !== "running" || !assets.ok || (caller && caller.revision !== assets.value.revision)) return;
  const run = runIdentity(store, text, deps.machine.host);
  if (!run || run.spec !== (spec ?? null)) return;
  const dir = deps.machine.directory(run.repository);
  const index = prepareMachine(dir, run.repository, deps.runner, localEnrollment(dir, run, deps));
  if (!index || store.read() !== text) return;
  const child = await ensureCoordinator(dir, assets.value, coordinatorEnv());
  if (!child || store.read() !== text) return;
  return { child, index, run, store, text, notice: "recovered" in child ? recovered : "" };
}

export async function afterStartup(root: string, args: readonly string[], result: string | Promise<string>) {
  const output = await result;
  const index = args.indexOf("--spec");
  const spec = index < 0 ? undefined : args[index + 1];
  const token = /^Controller: (\S+)$/m.exec(output)?.[1];
  if (!token) return output;
  const setup = await prepareCoordinator(root, spec, token).catch(() => undefined);
  return output + "\n" + (setup ? setup.notice + "Coordinator ready. Keep waiting until the first scheduling decision confirms continuation." : off);
}


const enabled = "Routine scheduling is on. I can keep filling eligible execution slots after this reply. PRs and approvals stay with the overseer.";

export async function delegateAfterSelection(root: string, spec: string | undefined, token: string, expected: string) {
  const setup = await prepareCoordinator(root, spec, token);
  if (!setup || setup.text !== expected) return off;
  const { child, index, run, store, text } = setup;
  const binding = { machine: index.machine, repository: run.repository, checkout: root, epoch: index.epoch,
    runtime: run.owner.session.source.runtime, generation: run.generation, revision: child.revision };
  const saved = await withControl<string | undefined>(store, text, undefined, () => {
    if (pendingPause(store, text)) return;
    const previous = storedGrant(text);
    if (previous) {
      if (!witnessed(store.path, text) || previous.version === 1) return;
      if (activeGrant(text, binding)) return text;
      if (previous.controller === pauseIdentity(text)) return;
    } else if (text.includes("## Delegated successor")) return;
    const next = issueGrant(text, binding);
    if (activeGrant(next, binding) && changeIfUnchanged(store.path, text, next)) return next;
  });
  if (!saved || !witnessed(store.path, saved)) return off;
  const live = await ensureCoordinator(index.directory, { root: child.root, revision: child.revision }, coordinatorEnv());
  return live && store.read() === saved && !pendingPause(store, saved) ? (setup.notice || ("recovered" in live ? recovered : "")) + enabled : off;
}
