import { join } from "node:path";
import { crewHost } from "../../runtime/crew-host";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { localEnrollment } from "../../crew/background-enrollment";
import { prepareMachine } from "../../crew/machine-index";
import { runIdentity } from "../../crew/background-admission";
import { ensureCoordinator } from "../../crew/coordinator-process";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { controllerProblem } from "./controller";

const off = "Automatic starts are off. Current workers can finish.";

export function coordinatorEnv() {
  const { CODEX_THREAD_ID, CLAUDE_CODE_SESSION_ID, CLAUDECODE, CODEX_HOME, ...env } = process.env;
  return env;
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
