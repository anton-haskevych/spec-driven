import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { ClaimPreview, ClaimRequest } from "../../claims/managed";
import type { Result } from "../../core/result";
import { LOCAL_CODEX, type RuntimeId } from "../sessions";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { type WriterInstallation } from "../writer-contract";
import { inspectCandidate } from "./candidate";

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

