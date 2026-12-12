import { isDeepStrictEqual } from "node:util";
import type { Holder } from "../../claims/remote-payload";
import type { Result } from "../../core/result";
import { pinnedWriterHost, type InstalledSelection, type InstalledSelectionDeps } from "./installed-selection";
import { runPairedOwnership } from "./paired-operations";
import type { WriterPair } from "./writer-pair";

export type RestartApproval = WriterPair & {
  common: string;
  holder: Holder;
  executionPath: string;
  selectionId: string;
  operation: { action: "activate"; restarted: true };
};

export interface InstalledRestart extends InstalledSelection {
  restarted: boolean;
  readApproval(): Promise<Result<RestartApproval>>;
}

const REFUSED = { ok: false, reason: "confirm the one-time restart for this checkout and current native selection" } as const;

export type RestartCatalogs = Pick<InstalledSelectionDeps, "codex" | "claude">;

export async function runInstalledRestart(input: InstalledRestart, catalogs?: RestartCatalogs): Promise<Result<string>> {
  try {
    if (input.restarted !== true || typeof input.readApproval !== "function") return REFUSED;
    const { cwd, executionPath, revision } = input;
    const expectedOwn = structuredClone(input.expectedOwn);
    const runtime = expectedOwn.source.runtime;
    const operation = { action: "activate", restarted: true } as const;
    const pinned = pinnedWriterHost({ cwd, revision, expectedOwn, executionPath, read: input.read.bind(input) }, catalogs ? { claude: catalogs.claude, codex: catalogs.codex } : undefined);
    const readApproval = input.readApproval.bind(input);
    const activated = await runPairedOwnership({ cwd, revision, expectedOwn, runtime, operation }, {
      readHost: pinned.readHost,
      async authorize(scope) {
        const { selectionId } = pinned;
        if (!selectionId) return REFUSED;
        const approval = await readApproval();
        return approval.ok === true && isDeepStrictEqual(approval.value, { ...scope, executionPath, selectionId })
          ? { ok: true, value: true } : REFUSED;
      },
    });
    if (!activated.ok) return activated;
    return typeof activated.value === "string" ? { ok: true, value: activated.value } : REFUSED;
  } catch {
    return REFUSED;
  }
}
