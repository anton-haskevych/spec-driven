import { join } from "node:path";
import { crewHost } from "../../runtime/crew-host";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { localEnrollment } from "../../crew/background-enrollment";
import { prepareMachine } from "../../crew/machine-index";
import { runIdentity } from "../../crew/background-admission";
import { ensureCoordinator } from "../../crew/coordinator-process";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { controllerProblem, withControl } from "./controller";
import { parseLaunchTitle } from "../../launch/title";
import { readReservations } from "../../crew/machine-participants";
import { receiptId } from "../../crew/ordinary-capacity";
import { reservationOf } from "../../crew/reservations-document";
import { activeGrant, issueGrant, pendingPause, storedGrant, witnessed } from "../../crew/run-authority";
import { changeIfUnchanged } from "../../claims/atomic-file";

const off = "Automatic starts are off. Current workers can finish.";

export function coordinatorEnv() {
  const keep = ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "TZ", "SSH_AUTH_SOCK", "CLAUDE_CONFIG_DIR",
    "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME",
    "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "NO_PROXY", "ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"];
  return Object.fromEntries(keep.flatMap(name => process.env[name] ? [[name, process.env[name]]] : []));
}

export async function prepareCoordinator(root: string, spec: string, token: string) {
  const deps = systemCrewDeps();
  const selected = runFileStore(root, deps.runner, spec);
  if (!selected.ok || !deps.machine) return;
  const store = selected.value;
  const text = store.read();
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  const host = crewHost();
  if (!text || controllerProblem(text, deps, token) || controllerToken(text) !== token
    || parseRunFile(text).state !== "running" || !assets.ok || (host && host.revision !== assets.value.revision)) return;
  const run = runIdentity(store, text, deps.machine.host);
  if (!run || run.spec !== spec) return;
  const dir = deps.machine.directory(run.repository);
  const index = prepareMachine(dir, run.repository, deps.runner, localEnrollment(dir, run, deps));
  if (!index || store.read() !== text) return;
  const child = await ensureCoordinator(dir, assets.value, coordinatorEnv());
  if (!child || store.read() !== text) return;
  return { child, index, run, store, text };
}

export async function afterStartup(root: string, args: readonly string[], result: string | Promise<string>) {
  const output = await result;
  const index = args.indexOf("--spec");
  const spec = args[index + 1];
  const token = /^Controller: (\S+)$/m.exec(output)?.[1];
  if (index < 0 || !spec || !token) return output;
  const setup = await prepareCoordinator(root, spec, token).catch(() => undefined);
  return output + "\n" + (setup ? "Coordinator ready. Keep waiting until the first scheduling decision confirms continuation." : off);
}


export async function delegateAfterPick(root: string, spec: string, token: string, firstId: string) {
  const setup = await prepareCoordinator(root, spec, token);
  if (!setup) return off;
  const { child, index, run, store, text } = setup;
  return withControl<string>(store, text, off, () => {
    const { launched, unanswered } = parseRunFile(text);
    const first = launched[0];
    if (pendingPause(store, text) || !first || launched.length !== 1 || first.id !== firstId || unanswered.length) return off;
    const title = parseLaunchTitle(first.title);
    if (title?.sub !== "execute" || !title.phase || title.spec !== spec) return off;
    const rows = readReservations(run.repository)?.filter(row => reservationOf(row).run === run.run);
    if (!rows || rows.length !== 1 || receiptId(rows[0]!) !== first.id) return off;
    const r = reservationOf(rows[0]!);
    const runtime = run.owner.session.source.runtime;
    if (r.generation !== run.generation || r.target.spec !== spec || r.target.id !== title.phase || r.target.kind !== "execute"
      || r.source.runtime !== runtime || (runtime === "codex" && r.revision !== child.revision)) return off;
    const binding = { machine: index.machine, repository: run.repository, checkout: root, epoch: index.epoch,
      runtime, generation: run.generation, revision: child.revision };
    const previous = storedGrant(text);
    if (previous && (previous.job !== first.id || previous.key !== r.launchKey || previous.stage !== "watch")) return off;
    if (previous && activeGrant(text, binding)) return witnessed(store.path, text) ? enabled : off;
    if (!previous && text.includes("## Delegated successor")) return off;
    const next = issueGrant(text, binding, { job: first.id, key: r.launchKey, phase: title.phase });
    return activeGrant(next, binding) && changeIfUnchanged(store.path, text, next) ? enabled : off;
  });
}

const enabled = "I can start one successor after the first handoff. I’ll stop at PR review.";
