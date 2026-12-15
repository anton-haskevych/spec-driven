import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../../../core/commit";
import type { Git } from "../../../../core/git";
import { samePhase } from "../../../../core/phase-title";
import type { Result } from "../../../../core/result";
import { completedFooter } from "../../../../crew/crew-line";
import { managedWorldCovered } from "../../crew/managed-world";
import { isRecord } from "../../../../core/frontmatter";
import type { CheckHeldPr } from "../../crew/held-pr-close-out";
import { reconcileWorker } from "../../../../crew/worker-reconcile";
import type { ControlFence, WorkerControlPort } from "../../crew/worker-control";
import { sameWorker, type OwnedWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import { checkoutPath } from "../../../../launch/request";
import type { ManagedTarget } from "../../../../trees/managed-state";
import { laneSpecBranch } from "../../../../pr/groups";
import { ownerOf } from "../../../../workspaces/owner";
import { sameSession } from "../../../../runtime/identity";
import type { CrewEntryPorts } from "./crew-entry-control";
import { pending } from "./crew-worker-read";
import { observeWorker, type NativeObservation, type WorkerReads } from "../../../../runtime/codex/worker-observe";
import { WorkerProcessReceipt } from "./worker-processes";
import type { WorkerTrial } from "./worker-reconnect";

// Only a trusted host can supply these witnesses. The archive adapter must
// condition control on the exact handle, never just the thread id.
export interface WorkerCleanup {
  groups?: import("./worker-group-coverage").WorkerGroupCoverage;
  footer?: string;
  handoff(handle: WorkerHandle, signal: AbortSignal): Promise<Result<{ handle: WorkerHandle; head: string }>>;
  archive: WorkerControlPort["control"];
  specBranch?: string;
}

type Read = CrewEntryPorts["read"];
type Sample = Extract<Awaited<ReturnType<Read>>, { ok: true }>["value"];

// Only local origins are supported. A handoff witness
// identifies the worker's commit. Git must independently agree on its history
// and the exact published branch tip.
function published(git: Git, start: ManagedTarget, spec: string, head: string) {
  if (!checkoutPath(start.base.url) || !fullCommit(start.head) || !fullCommit(head) || head === start.head) return false;
  const options = { timeoutMs: 1500 };
  const url = git.out(["remote", "get-url", "--all", "origin"], options);
  if (!url.ok || url.value !== start.base.url) return false;
  const ancestor = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", start.head, head], options);
  if (ancestor.code !== 0 || ancestor.stderr) return false;
  const subject = git.out(["--no-replace-objects", "log", "-1", "--format=%s", head], options);
  if (!subject.ok || !subject.value.startsWith("[handoff] " + spec + ":")) return false;
  const ref = "refs/heads/" + start.branch;
  const remote = git.out(["ls-remote", "--refs", "origin", ref], options);
  return remote.ok && remote.value === head + "\t" + ref;
}

function readyForCleanup(sample: Sample, handle: WorkerHandle, start: ManagedTarget,
  { head, specBranch, ...coverage }: { head: string; specBranch?: string; groups?: WorkerCleanup["groups"]; archived?: boolean }) {
  const { inputs, checkouts, held } = sample;
  const { target, cwd } = handle.reservation;
  const [tree] = checkouts;
  const matches = inputs.worktrees.filter(w => w.path === cwd || w.branch === start.branch);
  const [work] = matches;
  if (!managedWorldCovered(sample) || inputs.claimedWorktreePaths.has(cwd)
    || matches.length !== 1 || !work || work.path !== cwd || work.branch !== start.branch || work.head !== head
    || work.isMain || work.locked || work.detached || work.prunable || !inputs.worktreePaths.includes(cwd)
    || !inputs.remoteDocuments || !tree?.clean
    || (tree.checkout.mode === "spec-branch" ? !specBranch || laneSpecBranch(tree.checkout, start.branch) !== specBranch : !!specBranch) || checkouts.length !== 1
    || !isDeepStrictEqual(tree.assignment, { ...start, head }) || start.path !== cwd || target.kind !== "execute"
    || held.some(t => t.spec === target.spec && t.kind === "execute" && samePhase(t.id, target.id))) return false;
  const docs = [...inputs.documents, ...inputs.remoteDocuments.map(d => d.document)];
  if (docs.some(({ claim }) => claim.workspace === cwd || claim.branch === start.branch
    || (claim.spec === target.spec && samePhase(claim.phase, target.id)))) return false;
  if (coverage?.groups) return coverage.groups.roster(handle, inputs.snapshot.sessions, inputs.worktreePaths, !!coverage.archived);
  return inputs.snapshot.sessions.every(s => sameSession(s.ref, handle.session)
    ? s.cwd === cwd && !s.parent && !s.continuation && !s.attention && s.status === "idle"
    : ownerOf(s.cwd, inputs.worktreePaths) !== cwd);
}

export function verifiedHandoff(sample: Sample, handle: WorkerHandle, start: ManagedTarget, head: string, git: Git) {
  return readyForCleanup(sample, handle, start, { head }) && published(git, start, handle.reservation.target.spec, head);
}

export function cleanupChecks(
  base: Read, cleanup: WorkerCleanup | Omit<WorkerCleanup, "archive">, handle: WorkerHandle, start: ManagedTarget, git: Git, prior?: string,
) {
  let latest: Sample | undefined;
  let head = prior;
  const coverage = { groups: cleanup.groups, archived: false };
  const read: Read = async (...args) => {
    const sample = await base(...args);
    if (!sample.ok) return sample;
    latest = sample.value;
    coverage.archived = cleanup.groups?.archived() ?? false;
    // Recheck after observing and again before committing the release.
    if (head && !readyForCleanup(latest, handle, start, { head, specBranch: cleanup.specBranch, ...coverage })) {
      head = undefined;
      return pending;
    }
    return sample;
  };
  const closeOut = (saved: WorkerHandle): WorkerReads["closeOut"] => async (signal, final) => {
    const verifiedReport = cleanup.footer && final && cleanup.groups?.report(final, cleanup.footer);
    if (cleanup.groups ? !verifiedReport : cleanup.footer && (!final || completedFooter(final) !== cleanup.footer)) return pending;
    const proof = await cleanup.handoff(structuredClone(saved), signal);
    if (!proof.ok || !latest || signal.aborted) return pending;
    const { handle: worker, head: commit } = proof.value;
    if (!sameWorker(handle, worker) || (head && head !== commit) || !readyForCleanup(latest, handle, start, { head: commit, specBranch: cleanup.specBranch, ...coverage })
      || !published(git, start, handle.reservation.target.spec, commit)) return pending;
    head = commit;
    return { ok: true, value: { handle: saved, ...(verifiedReport && { verifiedReport }), facts: {
      kind: "execute", tree: start.path, dirty: false, pushed: true, handedOff: true, claimLive: false,
    } } };
  };
  return { read, closeOut, head: () => head };
}

export interface TerminalControl {
  processes?: WorkerProcessReceipt;
  terminate?(call: { method: "thread/backgroundTerminals/terminate"; threadId: string; processId: string },
    signal: AbortSignal): Promise<Result<unknown>>;
  termination?: "unknown" | "acknowledged";
}

interface ControlContext {
  worker: OwnedWorker;
  trial: WorkerTrial;
  checkPr?: CheckHeldPr;
  reads(): WorkerReads;
  bound(): boolean;
  supersede(read: NativeObservation): void;
  preventResume(): void;
}

function authorized(ctx: ControlContext, fence: ControlFence, signal: AbortSignal) {
  return !signal.aborted && ctx.bound() && (!ctx.trial.proof || ctx.trial.proof.current()) && fence.stillReserved();
}

async function latest(ctx: ControlContext, reads: WorkerReads, signal: AbortSignal) {
  const { handle } = ctx.worker;
  const result = await observeWorker(handle, reads, signal);
  if (!result.ok || signal.aborted || !ctx.bound()) return;
  if (result.value.newestTurn === handle.turn) return result.value;
  ctx.supersede(result.value);
}

async function terminateSurvivor(ctx: ControlContext, fence: ControlFence, signal: AbortSignal) {
  const { trial, worker: { handle } } = ctx;
  const { processes, terminate } = trial;
  if (!trial.proof || !processes || !terminate || !await fence.refresh() || signal.aborted) return;
  const reads = ctx.reads();
  let terminal: Record<string, unknown> | undefined;
  let command: Record<string, unknown> | undefined;
  const read = await latest(ctx, {
    ...reads,
    async read(call, cancel) {
      const result = await reads.read(call, cancel);
      if (call.method === "thread/backgroundTerminals/list" && result.ok && isRecord(result.value)) {
        const { data, nextCursor } = result.value;
        if (!call.cursor && nextCursor === null && Array.isArray(data) && data.length === 1 && isRecord(data[0]))
          terminal = structuredClone(data[0]);
      }
      return result;
    },
    processes(cancel, actions, activity) {
      if (actions.length === 1) command = actions[0];
      return reads.processes(cancel, actions, activity);
    },
  }, signal);
  if (!read || read.attention || read.activity !== "interrupted" || read.children?.yielded !== "present"
    || read.children.foreground !== "present" || read.children.descendants !== "present" || !terminal || !command) return;
  const processId = WorkerProcessReceipt.ownedTerminal(processes, handle, command, terminal);
  if (!processId || !authorized(ctx, fence, signal)) return;
  trial.termination = "unknown";
  const reply = await terminate({ method: "thread/backgroundTerminals/terminate", threadId: handle.session.id, processId }, signal);
  if (authorized(ctx, fence, signal) && reply.ok && isDeepStrictEqual(reply.value, { terminated: true }))
    trial.termination = "acknowledged";
}

export function controlWorkerTurn(ctx: ControlContext): WorkerControlPort["control"] {
  const { worker, trial, checkPr } = ctx;
  const { interrupt, archive } = trial;
  const { handle } = worker;
  return async (request, cancel, fence) => {
    if (!fence || request.action !== (archive ? "archive" : "interrupt") || !sameWorker(handle, request.handle)
      || !authorized(ctx, fence, cancel)) return pending;
    // Authority refresh may take seconds. Sample again without resuming, then check the saved intent synchronously.
    const read = await latest(ctx, ctx.reads(), cancel);
    if (reconcileWorker(worker, read, request, checkPr).kind !== "control" || !authorized(ctx, fence, cancel)) return pending;
    trial.attempted = { action: request.action, id: request.id };
    if (archive) {
      ctx.preventResume();
      const reply = await archive(structuredClone(request), cancel, {
        refresh: fence.refresh, stillReserved: () => authorized(ctx, fence, cancel),
      });
      if (cancel.aborted || !ctx.bound() || !reply.ok
        || !isDeepStrictEqual(reply.value, { ...request, outcome: "acknowledged" })) return pending;
      trial.receipt = structuredClone(reply.value);
      return reply;
    }
    if (!interrupt) return pending;
    const reply = await interrupt({ method: "turn/interrupt", threadId: handle.session.id, turnId: handle.turn }, cancel);
    if (!authorized(ctx, fence, cancel) || !reply.ok || !isDeepStrictEqual(reply.value, {})) return pending;
    trial.receipt = { ...request, outcome: "acknowledged" };
    await terminateSurvivor(ctx, fence, cancel);
    if (trial.termination === "unknown") return pending;
    return { ok: true, value: trial.receipt };
  };
}
