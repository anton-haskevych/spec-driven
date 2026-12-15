import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { ClaimPreview, ClaimRequest, Reservation } from "../../claims/managed";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { RuntimeId } from "../sessions";
import { activateWriter, rollbackWriter, verifyWriter, type WriterInstallation } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { managedReaders } from "./managed";

type Preview = { action: "preview"; for: ClaimPreview["action"]; spec: string; phase: string };
type Operation = { action: "activate"; restarted: boolean }
  | ({ generation: string } & ({ action: "rollback" } | Preview | ClaimRequest));

export interface OwnershipEntryRequest {
  cwd: string;
  runtime: RuntimeId;
  claudeRoot: string;
  codexRoot: string;
  revision: string;
  operation: Operation;
}

export function installedPair(request: Omit<OwnershipEntryRequest, "operation">, inspect = inspectCandidate): Result<WriterInstallation[]> {
  const { runtime, claudeRoot, codexRoot, revision } = request;
  const executing = realpathSync(join(import.meta.dir, "../../../../.."));
  if (claudeRoot === codexRoot || (runtime === "claude" ? claudeRoot : codexRoot) !== executing) {
    return { ok: false, reason: "verify both installed paths and run the initiating host's own package" };
  }
  const installations: WriterInstallation[] = [];
  for (const [source, root] of [[CLAUDE_CODE_SOURCE, claudeRoot], [LOCAL_CODEX, codexRoot]] as const) {
    const candidate = inspect(root);
    if (!candidate.ok) return candidate;
    if (candidate.value.root !== root || candidate.value.revision !== revision) {
      return { ok: false, reason: "installed path or candidate revision changed" };
    }
    installations.push({ source, candidate: candidate.value });
  }
  return { ok: true, value: installations };
}

export async function runOwnershipEntry(input: OwnershipEntryRequest, readers = managedReaders): Promise<Result<string | true | Reservation>> {
  try {
    const request = structuredClone(input);
    const { cwd, runtime, operation } = request;
    if (operation.action === "activate" ? operation.restarted !== true : !operation.generation) {
      return { ok: false, reason: "confirm the one-time restart or provide the active writer generation" };
    }
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(cwd, runtime);
    if (!native.ok) return native;
    const { own, holder, read, refreshSessions } = native.value;
    const writer = { projectDir: cwd, runner: systemRunner, own, installations: pair.value, inspectCandidate };
    if (operation.action === "activate" || operation.action === "rollback") {
      return await withWorkspaceLease<string | true>(cwd, systemRunner, async (verifyLease) => {
        const context = { ...writer, verifyLease, refreshSessions };
        if (operation.action === "rollback") {
          const current = verifyWriter(context, operation.generation);
          if (!current.ok) return current;
        }
        const board = await read();
        if (!board.ok) return board;
        const { snapshot } = board.value;
        return operation.action === "activate"
          ? activateWriter(context, snapshot, operation.restarted)
          : rollbackWriter(context, snapshot, operation.generation);
      });
    }
    const deps: OwnershipDeps = {
      own, holder, read, runner: systemRunner, now: () => new Date().toISOString(),
      verifyWriter: (verifyLease) => verifyWriter({ ...writer, verifyLease }, operation.generation),
    };
    if (operation.action === "preview") {
      const { spec, phase, for: action } = operation;
      return await previewOwnership(cwd, { spec, phase, action }, deps);
    }
    return await managedOwnership(cwd, operation, deps);
  } catch {
    return { ok: false, reason: "cannot verify installed ownership operation; preserve work and refresh host evidence" };
  }
}
