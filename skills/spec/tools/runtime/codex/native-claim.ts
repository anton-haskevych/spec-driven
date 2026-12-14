import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import { matchingMirror } from "../../claims/managed-owner";
import { claimOriginKey } from "../../claims/managed-store";
import { readHolder } from "../../claims/remote";
import type { Holder } from "../../claims/remote-payload";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSession, sameSource } from "../identity";
import type { SessionRef } from "../sessions";
import { readWriterGeneration } from "../writer-contract";
import { captureActiveCodex } from "./active-capture";
import { inspectCandidate, type CandidateAssets } from "./candidate";
import { installedSelection, pinnedWriterHost, type InstalledSelection } from "./installed-selection";
import { initialWriterProject } from "./writer-project";
import { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";
import { runPairedOwnership } from "./paired-operations";
import type { WriterPair } from "./writer-pair";

export type NativeClaim = { spec: string; phase: string } & (
  | { action: "take" }
  | { action: "preview"; for: "release" }
  | { action: "release"; expected: Reservation }
);

export type NativeClaimApproval = WriterPair & {
  common: string;
  holder: Holder;
  originKey: string;
  executionPath: string;
  selectionId: string;
  binding: string;
  operation: NativeClaim & { generation: string };
};

type Approve = (scope: NativeClaimApproval) => Promise<Result<NativeClaimApproval>>;
const denied = { ok: false, reason: "Exact approval required for this claim, checkout and active Codex input." } as const;
const changed = { ok: false, reason: "Cannot verify the current writer and claim. Refresh ownership before continuing." } as const;

function valid(request: NativeClaim): boolean {
  const { action, spec, phase } = request;
  if (typeof spec !== "string" || !SPEC_NAME.test(spec) || typeof phase !== "string"
    || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return false;
  const target = { action, spec, phase };
  if (action === "take") return isDeepStrictEqual(request, target);
  if (action === "preview") return isDeepStrictEqual(request, { ...target, for: "release" });
  return action === "release" && !!request.expected?.originKey && !!request.expected.local && !!request.expected.remote
    && isDeepStrictEqual(request, { ...target, expected: request.expected });
}

async function capture(cwd: string, expectedOwn: SessionRef, { root, revision }: CandidateAssets, action: NativeClaim["action"]) {
  for (const name of [action === "take" ? "spec-execute" : "spec-handoff", "spec"]) {
    const executionPath = join(root, "skills", name, "SKILL.md");
    const result = await captureActiveCodex({ cwd, expectedOwn, executionPath, revision });
    if (!result.ok) continue;
    // The turn ID alone survives edits to the user message. Require the capture's input digest too.
    const active = result.value;
    if ("binding" in active && typeof active.binding === "string" && /^[a-f0-9]{64}$/.test(active.binding))
      return { executionPath, binding: active.binding, selectionId: active.selectionId, refresh: active.refresh };
    return;
  }
}

export async function approvedNativeClaim(intended: NativeClaimApproval, approve: Approve): Promise<boolean> {
  const scope = structuredClone(intended);
  const decision = await approve(scope);
  return decision?.ok === true && isDeepStrictEqual(scope, intended) && isDeepStrictEqual(decision.value, intended);
}

export async function runNativeClaim(input: NativeClaim, approve: Approve): ReturnType<typeof runPairedOwnership> {
  try {
    const request = structuredClone(input);
    if (!valid(request) || typeof approve !== "function") return denied;
    const cwd = realpathSync(process.cwd());
    const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
    if (!assets.ok) return assets;
    const { revision } = assets.value;
    const native = await managedReaders(cwd, "codex");
    if (!native.ok) return native;
    if (!(await initialWriterProject(cwd, native.value)).ok) return changed;
    const { own, common, holder } = native.value;
    const git = gitAt(cwd, systemRunner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) return changed;
    const originKey = origin.value;
    if (request.action === "release") {
      const { local, remote } = request.expected;
      if (!local || !remote || request.expected.originKey !== originKey || !matchingMirror(local, remote, holder)
        || local.claim.spec !== request.spec || local.claim.phase !== request.phase
        || local.claim.workspace !== cwd || !sameSession(local.claim.ref, own)) return changed;
    }
    const active = await capture(cwd, own, assets.value, request.action);
    if (!active) return changed;
    const { executionPath, selectionId, binding, refresh } = active;
    function unchanged() {
      const dir = gitCommonDir(git);
      const current = claimOriginKey(git);
      return realpathSync(process.cwd()) === cwd && dir.ok && realpathSync(dir.value) === common
        && current.ok && current.value === originKey && isDeepStrictEqual(readHolder(git, hostname()), holder);
    }
    const selection: InstalledSelection = {
      cwd, revision, expectedOwn: own, executionPath,
      async read(dir, source, signal) {
        if (signal.aborted || dir !== cwd) return changed;
        const snapshot = { source, cwd, state: "complete" } as const;
        if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
        if (!sameSource(source, LOCAL_CODEX)) return changed;
        const row = await refresh(signal);
        return row.ok && unchanged() ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : changed;
      },
    };
    const selected = await installedSelection(selection);
    if (!selected.ok || selected.value.selectionId !== selectionId) return changed;
    const installations = installedPair(selected.value);
    if (!installations.ok) return installations;
    const generation = await withWorkspaceLease(cwd, systemRunner, async verifyLease =>
      readWriterGeneration({ projectDir: cwd, runner: systemRunner, own, installations: installations.value, inspectCandidate, verifyLease }));
    if (!generation.ok) return generation;
    const operation = { ...request, generation: generation.value };
    const scope = { ...selected.value, common, holder, originKey, executionPath, binding, operation };
    // Paired ownership does not call its privileged-action authorizer for these three operations.
    if (!await approvedNativeClaim(scope, approve)) return denied;
    if (!unchanged()) return changed;
    return await runPairedOwnership({ cwd, runtime: "codex", revision, expectedOwn: own, operation }, pinnedWriterHost(selection));
  } catch {
    return changed;
  }
}
