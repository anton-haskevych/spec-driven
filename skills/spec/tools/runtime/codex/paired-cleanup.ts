import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Holder } from "../../claims/remote-payload";
import { fullCommit } from "../../core/commit";
import type { Result } from "../../core/result";
import { sameSession, sameSource } from "../identity";
import { captureActiveCodex } from "./active-capture";
import { installedWriterHost } from "./installed-selection";
import { initialWriterProject } from "./writer-project";
import { managedReaders } from "./managed";
import { afterInstallation, type PreparedReader } from "./writer-host";
import { runPairedWorkspace, type PairedOperationsPort } from "./paired-operations";
import type { WorkspaceEntryRequest } from "./workspace-entry";
import type { WriterPair } from "./writer-pair";
import type { WriterSelectionSession } from "./writer-selection";

type Operation = WorkspaceEntryRequest["operation"];
export type CleanupApproval = WriterPair & {
  operation: Operation;
  common: string;
  holder: Holder;
  executionPath: string;
  selectionId: string;
};

export interface CleanupRequest {
  cwd: string;
  revision: string;
  entry: "spec" | "spec-execute" | "spec-handoff";
  operation: Operation;
  readApproval?(signal: AbortSignal): Promise<Result<CleanupApproval>>;
}

const REFUSED = { ok: false, reason: "verify the active workspace entry and exact cleanup authority before continuing" } as const;

function compatible(entry: CleanupRequest["entry"], operation: Operation) {
  const { action, base, generation, head, path, branch } = operation;
  if (![generation, path, branch, base?.url, base?.branch, head, base?.head].every(value => typeof value === "string" && value.trim())
    || !fullCommit(base.head) || !fullCommit(head)) return false;
  const keys = ["action", "generation", "path", "branch", "head", "base"];
  if (action === "prune") {
    if (!operation.evidence?.trim() || (entry !== "spec" && entry !== "spec-handoff")) return false;
    keys.push("evidence");
  } else {
    if ((action !== "create" && action !== "reuse") || (entry !== "spec" && entry !== "spec-execute")) return false;
    if (action === "create" && operation.freshPath === true) keys.push("freshPath");
  }
  return Object.keys(operation).every(key => keys.includes(key))
    && isDeepStrictEqual(base, { branch: base.branch, head: base.head, url: base.url });
}

export async function runPairedCleanup(input: CleanupRequest): ReturnType<typeof runPairedWorkspace> {
  try {
    const { cwd, revision, entry } = input;
    const operation = structuredClone(input.operation);
    const readApproval = input.readApproval?.bind(input);
    if (Object.keys(input).some(key => !["entry", "cwd", "revision", "operation", "readApproval"].includes(key))
      || !compatible(entry, operation) || cwd !== realpathSync.native(process.cwd())
      || !/^sha256:[a-f0-9]{64}$/.test(revision) || ((entry === "spec" || operation.action === "prune") && !readApproval)) return REFUSED;
    const codexRoot = realpathSync(join(import.meta.dir, "../../../../.."));
    const executionPath = join(codexRoot, "skills", entry, "SKILL.md");
    const runtime = "codex";
    const native = await managedReaders(cwd, runtime);
    if (!native.ok) return native;
    if (!(await initialWriterProject(cwd, native.value)).ok) return REFUSED;
    const { own, holder, common, refreshSessions } = native.value;
    const bootstrap = { cwd, revision, expectedOwn: own, executionPath };
    const captured = await captureActiveCodex(bootstrap);
    if (!captured.ok) return captured;
    const { selectionId, refresh } = captured.value;
    const installed = installedWriterHost({
      ...bootstrap,
      async read(dir, source, signal) {
        if (dir !== cwd || signal.aborted) return REFUSED;
        const live = await refreshSessions();
        if (!live.ok || signal.aborted || !live.value.coverage.some(row =>
          sameSource(source, row.source) && row.state === "complete")) return REFUSED;
        const sessions: WriterSelectionSession[] = [];
        for (const row of live.value.sessions) {
          if (!sameSource(row.ref.source, source)) continue;
          if (!sameSession(row.ref, own)) {
            sessions.push({ ref: row.ref, cwd: row.cwd, receipts: [] });
            continue;
          }
          if (row.cwd !== cwd || row.status !== "busy" || row.attention || row.parent || row.continuation) return REFUSED;
          const fresh = await refresh(signal);
          if (!fresh.ok) return fresh;
          sessions.push(fresh.value);
        }
        return { ok: true, value: { source, cwd, state: "complete", sessions } };
      },
    });
    const context = { cwd, revision, runtime, own, holder, common, operation, codexRoot, executionPath, selectionId } as const;
    return await runPairedWorkspace({ cwd, revision, runtime, expectedOwn: own, operation },
      cleanupWriters(installed, context, readApproval));
  } catch { return REFUSED; }
}

export function cleanupWriters(installed: PreparedReader, context: Omit<CleanupApproval, "claudeRoot">,
  readApproval: CleanupRequest["readApproval"]): PairedOperationsPort {
  const fixed = structuredClone(context);
  let approval: CleanupApproval | undefined;
  const readHost = afterInstallation(installed, async (host, signal) => {
    const result = { ok: true, value: host } as const;
    if (!readApproval || host.source.runtime !== "claude") return result;
    const claudeRoot = host.installations[0]?.root;
    if (!claudeRoot || signal.aborted) return REFUSED;
    const expected = { ...fixed, claudeRoot };
    const decision = await readApproval(signal);
    if (signal.aborted || decision.ok !== true || !isDeepStrictEqual(expected, decision.value)
      || (approval && !isDeepStrictEqual(approval, expected))) return REFUSED;
    approval = expected;
    return result;
  });
  return {
    readHost,
    async authorize(scope) {
      const { executionPath, selectionId } = fixed;
      return approval && isDeepStrictEqual(approval, { ...scope, executionPath, selectionId })
        ? { ok: true, value: true } : REFUSED;
    },
  };
}
