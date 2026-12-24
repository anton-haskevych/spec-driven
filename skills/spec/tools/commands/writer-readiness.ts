import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../core/run";
import { LOCAL_CODEX, type RuntimeId } from "../runtime/sessions";
import { readClaudeInstallation } from "../runtime/claude/installation";
import { inspectCandidate, type CandidateAssets } from "../runtime/package/candidate";
import { inspectCodexCatalog } from "../runtime/codex/installation";
import { configuredCodexCatalog } from "../runtime/codex/installation-rpc";

const unknown = { ok: false, reason: "Installation check unavailable. Shared Codex edits remain disabled." } as const;
const labels = { codex: "Codex", claude: "Claude Code" };

function label(assets: CandidateAssets) {
  return assets.version + " (" + assets.revision.slice(7, 19) + ")";
}

function report(runtime: RuntimeId, executing: CandidateAssets, codex: Result<CandidateAssets>, claude: Result<CandidateAssets>) {
  const selected = runtime === "codex" ? codex : claude;
  const configured = (name: RuntimeId, result: Result<CandidateAssets>) =>
    "Configured " + labels[name] + " plugin · " + (result.ok ? label(result.value) : "no verified installation");
  const match = !selected.ok ? "installation unverified"
    : selected.value.root === executing.root && selected.value.revision === executing.revision
      ? "matches the configured " + labels[runtime] + " plugin"
      : "differs from the configured " + labels[runtime] + " plugin";
  const pair = !codex.ok || !claude.ok ? "Could not verify both installations."
    : codex.value.root === claude.value.root ? "Both hosts point to the same directory. Separate installations are required."
    : codex.value.revision !== claude.value.revision ? "The installed package contents differ."
    : "The installed package contents match.";
  return [
    "spec-driven installation check",
    configured("codex", codex),
    configured("claude", claude),
    "Running package · " + label(executing) + " · " + match,
    pair,
    "Before first shared use, finish older jobs and restart older spec sessions once.",
    "Live sessions and restart status were not checked. Shared Codex edits remain disabled.",
  ].join("\n");
}

export async function writerReadiness(cwd: string, runtime: RuntimeId, cancel?: AbortSignal,
  deps: { runner: AsyncRunner; env: Env } = { runner: systemAsyncRunner, env: process.env }): Promise<Result<string>> {
  const deadline = AbortSignal.timeout(6_000);
  const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
  const expired = Promise.withResolvers<typeof unknown>();
  const abort = () => expired.resolve(unknown);
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted || (runtime !== "codex" && runtime !== "claude")
      || realpathSync(cwd) !== cwd || !statSync(cwd).isDirectory()) return unknown;
    const root = realpathSync(join(import.meta.dir, "../../../.."));
    const executing = inspectCandidate(root);
    if (!executing.ok) return unknown;
    const input = { cwd, source: LOCAL_CODEX, revision: executing.value.revision };
    const result = await Promise.race([expired.promise, Promise.all([
      configuredCodexCatalog(deps)(input, reader => inspectCodexCatalog(input, reader, signal)),
      readClaudeInstallation(cwd, deps.runner, signal),
    ])]);
    if (!Array.isArray(result) || signal.aborted || realpathSync(cwd) !== cwd) return unknown;
    const current = inspectCandidate(root);
    if (!current.ok || current.value.revision !== executing.value.revision) return unknown;
    return { ok: true, value: report(runtime, executing.value, result[0], result[1]) };
  } catch { return unknown; }
  finally { signal.removeEventListener("abort", abort); }
}
