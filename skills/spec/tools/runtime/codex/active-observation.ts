import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Env } from "../../core/env";
import { type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../sessions";
import { checkoutPath } from "../../launch/request";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { readCodexInstallation, type CodexInstallationReader } from "./installation";
import { connectPickup } from "./pickup-native";
import { socketInstance } from "./writer-instance";
import { localDaemon } from "./probe";
import { active, digest, token, type CaptureRequest } from "./active-turn";

export interface Deps {
  env: Env;
  runner: AsyncRunner;
  connect: typeof connectPickup;
  catalog?: CodexInstallationReader;
}

async function observe(input: CaptureRequest, deps: Deps, signal: AbortSignal, endpoint?: string) {
  const { cwd, expectedOwn, revision } = input;
  const own = () => {
    const id = resolveIdentity({ env: deps.env, sources: [LOCAL_CODEX] });
    return !signal.aborted && !deps.env.CODEX_HOME && id.ok && sameSession(id.value, expectedOwn);
  };
  if (!own() || !token(expectedOwn.id) || !checkoutPath(cwd)
    || !/^sha256:[a-f0-9]{64}$/.test(revision)) return;
  const root = realpathSync(join(import.meta.dir, "../../../../.."));
  return inspectTurn(input, deps, signal, { root, own, endpoint });
}

export async function inspectTurn(input: CaptureRequest, deps: Deps, signal: AbortSignal,
  { root, own, endpoint }: { root: string; own(): boolean; endpoint?: string }) {
  const { cwd, revision } = input;
  const daemon = await localDaemon(deps.runner);
  if (!daemon.ok || !own() || (endpoint && daemon.value.socketPath !== endpoint)) return;
  const socket = deps.connect === connectPickup ? socketInstance(daemon.value.socketPath) : undefined;
  const connected = await deps.connect(daemon.value.socketPath);
  if (!connected.ok) return;
  const rpc = connected.value;
  const close = () => rpc.close();
  if (signal.aborted) { close(); return; }
  signal.addEventListener("abort", close, { once: true });
  try {
    if (!own()) return;
    const before = await active(rpc, input, root, signal);
    if (!before || !own()) return;
    const installation = await readCodexInstallation({ cwd, source: LOCAL_CODEX, revision, skillPath: before.observed.skill.path }, deps.catalog ?? {
      source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params),
    }, signal);
    if (!installation.ok || installation.value.root !== root || !own()) return;
    const after = await active(rpc, input, root, signal);
    if (!after || !isDeepStrictEqual(before, after) || !own()) return;
    const latest = await localDaemon(deps.runner);
    if (!latest.ok || !isDeepStrictEqual(daemon.value, latest.value) || !own()) return;
    if (socket && !isDeepStrictEqual(socket, socketInstance(daemon.value.socketPath))) return;
    return { ...after, daemon: daemon.value, installation: installation.value, socket };
  } finally {
    signal.removeEventListener("abort", close);
    if (!signal.aborted) close();
  }
}

export async function read(input: CaptureRequest, deps: Deps, cancel?: AbortSignal, endpoint?: string) {
  const deadline = AbortSignal.timeout(5_000);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  const expired = Promise.withResolvers<undefined>();
  const abort = () => expired.resolve(undefined);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([observe(input, deps, signal, endpoint), expired.promise]);
  } catch { return; }
  finally { signal.removeEventListener("abort", abort); }
}
