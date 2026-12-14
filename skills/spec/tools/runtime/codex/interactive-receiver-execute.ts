import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir } from "../../core/git";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { delivered } from "../../launch/interactive-request-approval";
import { resolveIdentity } from "../resolve-identity";
import type { RestartCatalogs } from "./installed-restart";
import { runNativeExecute } from "./native-execute";

const pending = { ok: false, status: "pending",
  reason: "Verify delivery, launcher approval and phase ownership before working. Do not relaunch." } as const;

export async function runReceivedExecute(catalogs?: RestartCatalogs) {
  try {
    const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
    if (!own.ok || process.env.CODEX_HOME) return pending;
    const cwd = realpathSync(process.cwd());
    const common = gitCommonDir(gitAt(cwd, systemRunner));
    if (!common.ok) return pending;
    const attempt = delivered(common.value, cwd, own.value);
    if (!attempt) return pending;
    const { spec, phase } = attempt.target;
    const result = await runNativeExecute(spec, phase, catalogs, "witnessed");
    if (!result.ok || result.value.kind !== "ready") return pending;
    return { ok: true, value: { kind: "working", spec, phase, pack: result.value.pack } } as const;
  } catch { return pending; }
}
