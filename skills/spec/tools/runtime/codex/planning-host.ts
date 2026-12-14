import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import type { CycleHost, PlanningStep } from "./author-review-cycle";
import { inspectCandidate, type CandidateAssets } from "./candidate";
import { connectPickup } from "./pickup-native";
import { probeCodex } from "./probe";
import { connectProbeRpc } from "./probe-rpc";
import { connectReadOnly } from "./transport";

export type PlanningLocation = Pick<PlanningStep, "cwd" | "legacyProjectDir" | "revision" | "spec">;

// Only installation discovery goes to the isolated catalog. Native session
// identity, history and approval evidence always come from the configured daemon.
export async function withPlanningHost<S, T>(args: readonly string[], decode: (scope: PlanningLocation) => S | undefined,
  run: (step: S, host: CycleHost, assets: CandidateAssets) => Promise<T>) {
  const [installer, socket, revision, legacyProjectDir, spec] = args;
  if (args.length !== 5 || !installer || !socket || !revision || !legacyProjectDir || !spec || process.env.CODEX_HOME) return;
  if (!SPEC_NAME.test(spec) || !checkoutPath(legacyProjectDir) || realpathSync(legacyProjectDir) !== legacyProjectDir) return;
  const cwd = realpathSync(process.cwd());
  if (!checkoutPath(installer) || realpathSync(installer) !== installer
    || !checkoutPath(socket) || /[:?#%\\]/.test(socket) || !statSync(socket).isSocket()) return;
  const configured = realpathSync(join(homedir(), ".codex"));
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok || revision !== assets.value.revision || !assets.value.root.startsWith(installer + "/")
    || installer === configured || installer.startsWith(configured + "/") || configured.startsWith(installer + "/")) return;
  const step = decode({ cwd, legacyProjectDir, revision, spec });
  if (!step) return;
  const catalog = await connectProbeRpc({
    url: "ws+unix://" + socket, expectedHome: installer, timeoutMs: 3000, experimentalApi: true,
  }, () => {});
  if (!catalog.ok) return;
  try {
    const now = () => new Date().toISOString();
    return await run(step, {
      cwd, revision, now, env: process.env, runner: systemRunner, connect: connectPickup,
      observe: request => probeCodex(request, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: now() }),
      catalog: { source: LOCAL_CODEX, request: (method, params) => catalog.value.request(method, params) },
    }, assets.value);
  } finally { catalog.value.close(); }
}
