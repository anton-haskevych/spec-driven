import { pushVerifiedRecord } from "../../record/verified-push";
import { isDeepStrictEqual } from "node:util";
import { sessionBinding } from "../../commands/managed-board";
import { gitCommonDir, runnerName } from "../../core/git";
import type { Result } from "../../core/result";
import { loadSettings } from "../../playbook/settings";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { sessionFactsOf, treeFolder } from "../../sessions/facts";
import type { SessionActor } from "../../sessions/session-doc";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { writerSessionRefusal } from "../writer-state";
import { applyBoardDecision, type BoardChangeScope } from "./board-decision";
import { clearQueue } from "./field-request-guard";
import type { bindBoardWriter } from "./paired-board-writer";
import type { BoardChange } from "./phase-structure";

type Writer = Pick<Extract<Awaited<ReturnType<typeof bindBoardWriter>>, { ok: true }>, "scope" | "git" | "bound">;
type Decision = {
  request: BoardChange;
  expectedTip: string;
  generation: string;
  planVersion: number;
  now: Date;
  current(): boolean;
  approve(scope: BoardChangeScope): Promise<Result<true>>;
};
type Publication =
  | { kind: "landed"; sha: string; notes: string[] }
  | { kind: "queued"; pending: number; notes: string[] }
  | { kind: "synced"; sha: string; pending: number; line: string }
  | { kind: "conflict"; pending: number };
const stale = { ok: false, reason: "Verify the approved board change, writer and pending receipt before retrying." } as const;

function observePublication(port: RecordPort, request: BoardChange) {
  let accepted: string | undefined;
  let pushed: string | undefined;
  const observed: RecordPort = {
    ...port,
    includesAttempt(tip, sha, marker) {
      const result = port.includesAttempt?.(tip, sha, marker);
      if (result?.ok && result.value) accepted = sha;
      return result ?? stale;
    },
    push(sha, lease) {
      const result = "intent" in request ? pushVerifiedRecord(port, sha, lease) : port.push(sha, lease);
      if (result.kind === "pushed") pushed = sha;
      return result;
    },
  };
  return { observed, accepted: () => accepted, pushed: () => pushed };
}

function publication(result: Awaited<ReturnType<typeof applyBoardDecision>>, proof: ReturnType<typeof observePublication>,
  target: { common: string; expectedTip: string }): Result<Publication> {
  if (result.kind === "queued") return { ok: true, value: { ...result, notes: [] } };
  if (result.kind === "conflict" && "entry" in result) return { ok: true, value: { kind: "conflict", pending: 1 } };
  if (result.kind !== "landed" && result.kind !== "reconciled") return stale;
  const tip = proof.observed.fetchTip();
  const pushed = proof.pushed();
  if (tip.kind !== "at" || tip.sha !== (pushed ?? target.expectedTip) || !clearQueue(target.common)) return stale;
  if (result.kind === "landed") return result.tip === pushed
    ? { ok: true, value: { kind: "landed", sha: result.tip, notes: [] } } : stale;
  const sha = pushed ?? proof.accepted();
  return { ok: true, value: { kind: "synced", sha: sha ?? tip.sha, pending: 0,
    line: sha ? "Verified the field at " + sha + "." : "The field already has the requested value. Cleared the local receipt." } };
}

export async function publishBoardChange(writer: Writer, decision: Decision):
  Promise<Result<Publication> & { attemptedBy?: SessionActor }> {
  const { git, bound, scope: { cwd, common, own, holder } } = writer;
  const { runner, env, installations, inspectCandidate } = bound;
  const { expectedTip, generation, planVersion, now, request } = decision;
  const actor = { ref: own, host: holder.host };
  const result = await withWorkspaceLease<Publication>(cwd, runner, async verifyLease => {
    const context = { projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease };
    const boardSession = sessionBinding(context, generation, bound);
    if (!boardSession.verifyLease().ok) return stale;
    const snapshot = await bound.refreshSessions();
    if (!snapshot.ok || writerSessionRefusal(git, { projectDir: cwd, own, sources: boardSession.sources,
      snapshot: snapshot.value, rollback: false })) return stale;
    const port = gitRecordPort(git);
    const identity = () => sessionFactsOf(git, own, treeFolder(git, cwd), holder.host);
    const facts = identity();
    if (!port || !facts?.branch || facts.who !== holder.user) return stale;
    const verifySource = () => {
      const dir = gitCommonDir(git);
      const user = runnerName(git);
      const settings = loadSettings(cwd);
      return dir.ok && dir.value === common && user.ok && user.value === holder.user && settings.board.record
        && settings.docs === "main" && isDeepStrictEqual(identity(), facts) && decision.current()
        ? { ok: true, value: true } as const : stale;
    };
    const proof = observePublication(port, request);
    const sent = await applyBoardDecision({ expectedTip, generation, planVersion }, request, decision.approve, {
      cwd, common, facts, generation, boardSession, env, port: proof.observed, now: () => now, verifySource,
    });
    if (!boardSession.verifyLease().ok || !verifySource().ok) return stale;
    return publication(sent, proof, { expectedTip, common });
  });
  return { ...result, attemptedBy: actor };
}
