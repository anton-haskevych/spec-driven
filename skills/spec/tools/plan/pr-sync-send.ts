import { pushVerifiedRecord } from "../record/verified-push";
import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import type { PrEvidence, PrSyncDeps as ManagedDeps, PrSyncRequest, writeManagedPrSync } from "../commands/managed-pr-sync";
import type { FileChange } from "../core/land-on-ref";
import type { RecordPorts } from "../core/git-seams";
import type { Result } from "../core/result";
import { isPlainObject, parseDoc } from "../record/document";
import { openRecordView } from "../record/view";
import type { SessionRef } from "../runtime/sessions";
import { prBranch, readPrDoc } from "./docs/pr-doc";
import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { writeRecord, type StoreWrite } from "../record/write";
import { legacyEffect } from "../runtime/legacy-writer";
import { prDocPath, validateRecordDoc } from "./kinds";
import { prSyncPlan, type IsAncestor, type PrObserved } from "./pr-sync";
import type { JoinedPlan } from "./state-source";
import { recordWorld } from "./record-send";
import { upgradeIfBehind } from "./upgrade-send";

export interface PrSyncDeps {
  runner: Runner;
  env: Env;
  now: () => Date;
}

// A direct write, never queued: a pr command has just reached GitHub, and the next pr status or board load
// repeats a sync that didn't land. The lines returned are upgrade notes and a write that didn't land.
export async function recordPr(projectDir: string, joined: JoinedPlan, seen: PrObserved, command: string, deps: PrSyncDeps): Promise<string[]> {
  const result = await legacyEffect(projectDir, deps.runner, async () => {
    const spec = joined.spec.name;
    const world = recordWorld(projectDir, deps);
    if (world.identityProblem) return [`${command}: PR #${seen.number} not recorded: ${world.identityProblem}`];
    const notes = await upgradeIfBehind(world, projectDir, joined, deps.runner);
    if (!world.port) return [...notes, `${command}: PR #${seen.number} not recorded: this repo has no origin`];
    const written = await writeRecord(world.port, prSyncPlan([{ spec, seen }], gitAncestry(gitAt(projectDir, deps.runner))), { validate: validateRecordDoc });
    const failure = failureOf(written);
    return failure ? [...notes, `${command}: PR #${seen.number} not recorded on the board: ${failure}; the next pr status records it`] : notes;
  });
  return result.ok ? result.value : [`${command}: PR #${seen.number} not recorded on the board: ${result.reason}`];
}

export function gitAncestry(git: Git): IsAncestor {
  return (sha, of) => git.run(["merge-base", "--is-ancestor", sha, of]).code === 0;
}

export function failureOf(written: StoreWrite): string | undefined {
  switch (written.kind) {
    case "landed":
    case "unchanged":
      return undefined;
    case "offline":
      return "origin unreachable";
    case "refused":
    case "failed":
      return written.reason;
    case "invalid":
      return written.problems.join("; ");
    case "conflict":
      return `${written.path} changed while it was written`;
  }
}

export function statusChange(request: PrSyncRequest, prior: Record<string, unknown>, changes: readonly FileChange[]) {
  const [change] = changes;
  if (changes.length !== 1 || change?.path !== prDocPath(request.spec, request.group) || !change.text) return;
  const doc = parseDoc(change.text);
  const next = readPrDoc(doc).doc?.state;
  if (next !== "green" && next !== "draft" && next !== "open") return;
  if (isDeepStrictEqual(doc, { ...prior, state: next })) return { next, expectedText: change.text } as const;
}

export interface PrProposal {
  request: PrSyncRequest;
  tip: string;
  evidence: PrEvidence;
  next: "open" | "draft" | "green";
  expectedText?: string;
}

export interface PrApproval extends PrProposal {
  cwd: string;
  own: SessionRef;
  prior: Record<string, unknown>;
}

interface ApprovalPorts extends Omit<ManagedDeps, "seams"> {
  board: RecordPorts;
  pending(): number | null;
  authorize(scope: PrApproval): Promise<Result<true>>;
  write: typeof writeManagedPrSync;
}

export type PrStatusAuthority = Pick<ApprovalPorts, "pending" | "authorize"> & { proposal: PrProposal };

const changed = { ok: false, reason: "PR, head or board changed. Review the pending sync again." } as const;

function queueProblem(deps: ApprovalPorts) {
  try {
    const count = deps.pending();
    if (count === 0) return;
    if (count !== null && Number.isSafeInteger(count) && count > 0)
      return "Keep the local queue intact. Pending changes: " + count;
  } catch { /* Unreadable work is still pending. */ }
  return "Pending work is unknown. Keep the local queue intact.";
}

function linkedProposal(scope: PrApproval) {
  const { request, evidence, prior, next } = scope;
  const { group, spec, number, headRefOid } = request;
  const { view, originKey, headOriginKey, authorization } = evidence;
  const doc = readPrDoc(prior).doc;
  return request.action === "pr-sync" && typeof headRefOid === "string" && validClaimSha(headRefOid)
    && Number.isSafeInteger(number) && number > 0 && authorization === "allowed" && originKey && originKey === headOriginKey
    && view.state === "OPEN" && !view.closedAt && !view.mergeCommit && view.headRefOid === headRefOid && view.number === number
    && doc && doc.branch === prBranch(spec, group) && doc.branch === view.headRefName && doc.group === group
    && doc.number === number && doc.headRefOid === headRefOid && !doc.mergedAt && !doc.mergedSha
    && !("version" in prior || "schemaVersion" in prior)
    && [doc.state, next].every(state => ["open", "draft", "green"].includes(state));
}

function freshPr(scope: PrApproval, deps: ApprovalPorts, branch: string): Result<PrEvidence> {
  if (branch !== scope.evidence.view.headRefName) return changed;
  const fresh = deps.readPr(branch);
  if (!fresh.ok || !isDeepStrictEqual(fresh.value, scope.evidence) || !isDeepStrictEqual(deps.boardSession.own, scope.own))
    return changed;
  const reason = queueProblem(deps);
  return reason ? { ok: false, reason } : fresh;
}

function approvedBoard(scope: PrApproval, deps: ApprovalPorts): RecordPorts {
  const { port, read } = deps.board;
  const tip = { kind: "at", sha: scope.tip };
  const failed = { kind: "failed", reason: changed.reason } as const;
  return { read, port: {
    ...port,
    fetchTip() {
      const current = port.fetchTip();
      return isDeepStrictEqual(current, tip) ? current : failed;
    },
    commit(base, changes, message) {
      const approved = statusChange(scope.request, scope.prior, changes);
      if (!isDeepStrictEqual(base, tip) || !approved || approved.next !== scope.next
        || (scope.expectedText !== undefined && approved.expectedText !== scope.expectedText)) return changed;
      return port.commit(base, changes, message);
    },
    push(commit, lease) {
      if (!isDeepStrictEqual(lease, tip)) return failed;
      const fresh = freshPr(scope, deps, scope.evidence.view.headRefName);
      if (!fresh.ok) return { kind: "failed", reason: fresh.reason };
      const held = deps.boardSession.verifyLease();
      if (!held.ok) return { kind: "failed", reason: held.reason };
      const reason = queueProblem(deps);
      return reason ? { kind: "failed", reason } : pushVerifiedRecord(port, commit, lease);
    },
  } };
}

export async function sendApprovedPr(cwd: string, input: PrProposal, deps: ApprovalPorts) {
  try {
    const proposal = structuredClone(input);
    const { request, tip, evidence } = proposal;
    const reason = queueProblem(deps);
    if (reason) return { ok: false, reason } as const;
    if (typeof tip !== "string" || !validClaimSha(tip)) return changed;
    const record = openRecordView(deps.board.port, { kind: "at", sha: tip });
    if (!record.ok) return record;
    const prior = record.value.doc(prDocPath(request.spec, request.group));
    if (!isPlainObject(prior)) return changed;
    const scope = { ...proposal, cwd, own: structuredClone(deps.boardSession.own), prior };
    if (!linkedProposal(scope)) return changed;
    const initial = freshPr(scope, deps, evidence.view.headRefName);
    if (!initial.ok) return initial;
    const copy = structuredClone(scope);
    const approval = await deps.authorize(copy);
    if (approval?.ok !== true || approval.value !== true || !isDeepStrictEqual(copy, scope))
      return { ok: false, reason: "Exact PR sync approval required." } as const;
    const verified = freshPr(scope, deps, evidence.view.headRefName);
    if (!verified.ok) return verified;
    return await deps.write(cwd, request, {
      runner: deps.runner, env: deps.env, now: deps.now, boardSession: deps.boardSession,
      seams: { recordPorts: () => approvedBoard(scope, deps) },
      readPr: branch => freshPr(scope, deps, branch),
    });
  } catch { return { ok: false, reason: "Cannot verify PR sync. Inspect the board and keep pending work intact." } as const; }
}
