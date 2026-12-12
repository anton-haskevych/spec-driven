import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSource } from "../identity";
import { readCodexInstallation, type CodexInstallation, type CodexInstallationReader } from "./installation";
import { localDaemon } from "./probe";
import { connectProbeRpc, type ProbeRpc } from "./probe-rpc";

interface Dependencies {
  env: Env;
  runner: AsyncRunner;
}

type CatalogRequest = Parameters<typeof readCodexInstallation>[0] & { endpoint?: string };
const UNAVAILABLE = { ok: false, reason: "cannot verify configured Codex installation endpoint" } as const;

export function configuredCodexInstallation(deps?: Dependencies) {
  const catalog = configuredCodexCatalog(deps);
  return (input: CatalogRequest, cancel?: AbortSignal): Promise<Result<CodexInstallation>> =>
    catalog(input, reader => readCodexInstallation(input, reader, cancel));
}

export function configuredCodexCatalog({ env, runner }: Dependencies = { env: process.env, runner: systemAsyncRunner }) {
  const home = join(homedir(), ".codex");
  let endpoint: string | undefined;

  return async <T>(input: CatalogRequest, observe: (reader: CodexInstallationReader) => Promise<Result<T>>): Promise<Result<T>> => {
    const { cwd, endpoint: expected, revision, skillPath } = input;
    let active = true;
    const bound = (signal: AbortSignal) => active && !signal.aborted && !env.CODEX_HOME && join(homedir(), ".codex") === home
      && input.cwd === cwd && input.endpoint === expected && sameSource(input.source, LOCAL_CODEX)
      && input.revision === revision && input.skillPath === skillPath
      && realpathSync(cwd) === cwd && statSync(cwd).isDirectory();

    async function checkEndpoint(signal: AbortSignal) {
      if (!bound(signal)) return false;
      const daemon = await localDaemon({ run: (argv, options) => runner.run(argv, { ...options, cwd }) });
      if (!daemon.ok || !bound(signal)) return false;
      const { socketPath } = daemon.value;
      if (expected !== undefined && expected !== socketPath) return false;
      endpoint ??= socketPath;
      return endpoint === socketPath;
    }

    let rpc: ProbeRpc | undefined;
    let connecting = false;
    const request: CodexInstallationReader["request"] = async (method, params, signal) => {
      if (params.cwds.length !== 1 || params.cwds[0] !== cwd || !bound(signal)) return UNAVAILABLE;
      if (method === "skills/list" && rpc && params.forceReload === true) {
        const skills = await rpc.request("skills/list", { cwds: [cwd], forceReload: true });
        return skills.ok && await checkEndpoint(signal) ? skills : UNAVAILABLE;
      }
      if (method !== "plugin/installed" || connecting || params.forceReload !== undefined) return UNAVAILABLE;
      connecting = true;
      if (!await checkEndpoint(signal)) return UNAVAILABLE;
      const connected = await connectProbeRpc({
        url: `ws+unix://${endpoint}`, expectedHome: home, timeoutMs: 3000, experimentalApi: true,
      }, () => {});
      if (!connected.ok) return UNAVAILABLE;
      if (!active || signal.aborted) {
        connected.value.close();
        return UNAVAILABLE;
      }
      rpc = connected.value;
      if (!bound(signal)) return UNAVAILABLE;
      return rpc.request("plugin/installed", { cwds: [cwd] });
    };

    try {
      return await observe({ source: { ...LOCAL_CODEX }, request });
    } catch {
      return UNAVAILABLE;
    } finally {
      active = false;
      rpc?.close();
    }
  };
}
