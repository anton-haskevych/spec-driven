import { realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import type { AsyncRunner } from "../../core/run";
import { inspectCandidate, type CandidateAssets } from "../codex/candidate";

const MARKETPLACE = "spec-driven@spec-driven-marketplace";
const INLINE = "spec-driven@inline";
const UNVERIFIED = { ok: false, reason: "cannot verify one enabled Claude installation for this workspace" } as const;

export interface ClaudeInstallation extends CandidateAssets {
  id: typeof MARKETPLACE | typeof INLINE;
  enabled: true;
}

function canonicalDirectory(path: unknown): path is string {
  return typeof path === "string" && isAbsolute(path) && realpathSync(path) === path && statSync(path).isDirectory();
}

function installation(id: ClaudeInstallation["id"], root: unknown, version: unknown): Result<ClaudeInstallation> {
  if (!canonicalDirectory(root) || typeof version !== "string") return UNVERIFIED;
  const assets = inspectCandidate(root);
  if (!assets.ok || assets.value.root !== root || assets.value.version !== version) return UNVERIFIED;
  return { ok: true, value: { id, enabled: true, ...assets.value } };
}

function noLoadErrors(errors: unknown) {
  return errors === undefined || (Array.isArray(errors) && errors.length === 0);
}

function selectedInstallation(cwd: string, rows: unknown): Result<ClaudeInstallation> {
  if (!Array.isArray(rows)) return UNVERIFIED;
  let selected: Record<string, unknown> | undefined;
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== "string" || !/^[^@\s]+@[^@\s]+$/.test(row.id)) return UNVERIFIED;
    if (!row.id.startsWith("spec-driven@")) continue;
    if (row.scope === "local" || row.scope === "project") {
      const path = row.projectPath;
      if (typeof path !== "string" || !isAbsolute(path) || resolve(path) !== path || path.includes("\0")) return UNVERIFIED;
      if (path !== cwd) continue;
    } else if (row.scope !== "user" || row.projectPath !== undefined) return UNVERIFIED;
    if (selected || row.id !== MARKETPLACE || row.enabled !== true || !noLoadErrors(row.errors) || !noLoadErrors(row.errorDetails)
      || row.readFromFolder !== undefined || row.folderVersion !== undefined) return UNVERIFIED;
    selected = row;
  }
  return selected ? installation(MARKETPLACE, selected.installPath, selected.version) : UNVERIFIED;
}

export async function readClaudeInstallation(cwd: string, runner: AsyncRunner, signal: AbortSignal): Promise<Result<ClaudeInstallation>> {
  try {
    if (signal.aborted || !canonicalDirectory(cwd)) return UNVERIFIED;
    const result = await runner.run(["claude", "plugin", "list", "--json"], { cwd, timeoutMs: 5_000 });
    if (signal.aborted || result.code !== 0 || result.stderr || result.stdout.length > 4_000_000 || !canonicalDirectory(cwd)) return UNVERIFIED;
    return selectedInstallation(cwd, JSON.parse(result.stdout));
  } catch {
    return UNVERIFIED;
  }
}

export interface IsolatedClaudeSessionProof {
  cwd: string;
  root: string;
  revisionAtLoad: string;
  plugins: unknown;
}

export function inspectClaudeSessionInstallation(cwd: string, proof: IsolatedClaudeSessionProof): Result<ClaudeInstallation> {
  try {
    if (proof.cwd !== cwd || !canonicalDirectory(cwd) || !Array.isArray(proof.plugins)) return UNVERIFIED;
    let selected: Record<string, unknown> | undefined;
    for (const plugin of proof.plugins) {
      if (!isRecord(plugin) || typeof plugin.name !== "string" || typeof plugin.source !== "string") return UNVERIFIED;
      if (plugin.name !== "spec-driven" && !plugin.source.startsWith("spec-driven@")) continue;
      if (selected || plugin.name !== "spec-driven" || plugin.source !== INLINE || plugin.path !== proof.root) return UNVERIFIED;
      selected = plugin;
    }
    if (!selected) return UNVERIFIED;
    const found = installation(INLINE, proof.root, selected.version);
    return found.ok && found.value.revision === proof.revisionAtLoad ? found : UNVERIFIED;
  } catch {
    return UNVERIFIED;
  }
}
