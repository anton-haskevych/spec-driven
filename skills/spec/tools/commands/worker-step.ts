import { isDeepStrictEqual } from "node:util";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import type { Reservation } from "../claims/managed";
import type { Env } from "../core/env";
import { isGateItem } from "../core/gate";
import type { Git } from "../core/git";
import { noteBody } from "../core/handoff-note";
import type { Result } from "../core/result";
import { completedFooter } from "../crew/crew-line";
import type { WorkerHandle } from "../crew/worker-ownership";
import { isLaneGroup } from "../plan/docs/spec-branch-rules";
import { phaseDocPath } from "../plan/kinds";
import { phaseDocDone, readWritablePlan } from "../plan/state-source";
import { cleanHandoff, publishedFeature, sendPublication } from "../publish/managed-handoff";
import { openQuestionOn } from "../questions/on-phase";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot } from "../record/view";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { managedBoard, type ManagedBoardDeps } from "./managed-board";
import { claimDeps, type HandoffRequest, verifyClaim } from "./managed-handoff";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "./managed-ownership";
import { prepareSend, sendPhase } from "./phase-send";
import { checkWorkerFiles } from "./worker-check";
import { keep, type PublishedHandoff } from "./release-check";

export interface WorkerStep {
  bounded?: true;
  helpers?: import("../workspaces/worker-roster").HelperReader;
  handle: WorkerHandle;
  cwd: string;
  git: Git;
  branch: string;
  start: string;
  head: string;
  original: string;
  tip: string;
  marker: string;
  generation: string;
  base: { branch: string; head: string };
  writer: Pick<ManagedBoardDeps, "crewWriter" | "exclusive" | "runner" | "inspectCandidate" | "installations" | "own">;
  ownership: OwnershipDeps;
  current(): boolean;
  active(): Promise<boolean>;
  prepareLane(step: WorkerStep, group: string, registeredTip: string): Promise<Result<string>>;
  laneProgress(step: WorkerStep, request: HandoffRequest, reserve: () => boolean): Result<true>;
  publishLane(step: WorkerStep, group: string, request: HandoffRequest): Promise<Result<PublishedHandoff>>;
  release(step: WorkerStep, proof: PublishedHandoff): Promise<boolean>;
}

function boardDeps(step: WorkerStep, env: Env): ManagedBoardDeps {
  const { writer, ownership: { holder, read } } = step;
  return { ...writer, env, holder, read, now: () => new Date(), async refreshSessions() {
    const result = await read();
    return result.ok ? { ok: true, value: result.value.snapshot } : result;
  } };
}

async function phaseOf(step: WorkerStep) {
  const { git, handle: { reservation, session }, original, tip } = step;
  const { target: { spec, id: phase } } = reservation;
  const inputs = await step.ownership.read();
  const port = gitRecordPort(git);
  if (!inputs.ok || !port) return;
  const { record } = inputs.value.plans;
  if (record.kind !== "read" || record.view.tip.kind !== "at" || record.view.tip.sha !== tip) return;
  const view = record.view;
  const initial = readRecordSnapshot(port, original);
  const start = initial.ok && readWritablePlan(initial.value, spec);
  const plan = readWritablePlan(view, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const before = start && start.phases.find(p => p.id === phase);
  const phaseVersion = view.version(phaseDocPath(spec, phase));
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok || head.value !== step.head || !phaseVersion || !start || !before || !row || !plan || !row.code
    || row.deployed || row.parks?.length || openQuestionOn(plan, phase) || !isDeepStrictEqual(start.spec, plan.spec)
    || !isDeepStrictEqual({ ...row, tasks: before.tasks, handoff: before.handoff }, { ...before, handoff: before.handoff })
    || !isDeepStrictEqual(row.tasks.map(t => [t.id, t.text, t.gate]), before.tasks.map(t => [t.id, t.text, t.gate]))) return;
  const actor = { ref: session, host: reservation.machine };
  const evidence = head.value + " on origin/" + step.branch;
  const changes = row.tasks.filter((task, i) => !isDeepStrictEqual(task, before.tasks[i]));
  if (changes.some(item => !item.done || item.unpushed || item.evidence !== evidence || !isDeepStrictEqual(item.doneBySession, actor)
    || before.tasks.some(t => t.id === item.id && t.done))) return;
  const lane = row.pr && isLaneGroup(plan.spec.specBranch, row.pr) ? row.pr : undefined;
  if (plan.spec.specBranch && !lane) return;
  return { spec, phase, lane, before, row, phaseVersion, actor, head: head.value, changes, port, view, evidence };
}

type Phase = NonNullable<Awaited<ReturnType<typeof phaseOf>>>;

async function startWork(step: WorkerStep, phase: Phase, deps: ManagedBoardDeps) {
  const { cwd, generation, ownership } = step;
  if (phase.head !== step.start || phase.changes.length || phase.view.version(sessionDocPath(ownership.own))
    || !isDeepStrictEqual(phase.before, phase.row) || (!phase.lane && !publishedFeature(step.git, step.branch, step.start))) return keep;
  const taken = await managedOwnership(cwd, { action: "take", spec: phase.spec, phase: phase.phase }, ownership);
  if (!taken.ok || taken.value !== "taken" || !await step.active()) return keep;
  const registered = await managedBoard(cwd, { action: "register", mode: "execute", spec: phase.spec, generation }, deps);
  if (!registered.ok || registered.value.kind !== "registered") return registered.ok ? keep : registered;
  const tip = phase.port.fetchTip();
  if (tip.kind !== "at" || tip.sha !== registered.value.sha || !step.current()) return keep;
  if (phase.lane) return step.prepareLane(step, phase.lane, tip.sha);
  return { ok: true, value: "Claim taken and worker registered." } as const;
}

function handoff(step: WorkerStep, phase: Phase, expected: Reservation): HandoffRequest {
  const { spec, phase: id, head, row } = phase;
  return { spec, phase: id, head, expected, defaultBranch: step.base.branch, docs: "main", note: row.handoff?.note ?? null,
    plan: { kind: "joined", recordHead: step.tip }, approvedHeads: { branch: head, main: step.base.head, board: step.tip } };
}

async function publishCode(step: WorkerStep, request: HandoffRequest, lane?: string) {
  const { cwd, git, ownership, branch, start, base, tip } = step;
  const { head } = request;
  return withWorkspaceLease(cwd, ownership.runner, async verify => {
    const claims = claimDeps(ownership, verify, request);
    if (head === start || branch === base.branch || !cleanHandoff(git, request).ok
      || !(await verifyClaim({ git, dir: cwd, claims, request })).ok || !await step.active()
      || !claims.verifyLease().ok || !step.current()) return keep;
    const previous = { branch: start, board: tip, main: base.head };
    const file = step.marker + ".code";
    const intent = JSON.stringify({ handle: step.handle, start, branch, head, base, claim: request.expected });
    if (publishedFeature(git, branch, head)) {
      return readIfPresent(file) === intent ? { ok: true, value: true } : keep;
    }
    const reserve = () => createExclusive(file, intent, crypto.randomUUID())
      && step.current() && readIfPresent(file) === intent && claims.verifyLease().ok;
    if (!lane && (!publishedFeature(git, branch, start) || !reserve())) return keep;
    const sent = lane ? step.laneProgress(step, request, reserve)
      : sendPublication(git, { branch, defaultBranch: base.branch }, head, { main: base.head }, previous, request.plan);
    return sent.ok && publishedFeature(git, branch, head) ? sent : keep;
  });
}

async function progress(step: WorkerStep, phase: Phase, request: HandoffRequest,
  input: { deps: ManagedBoardDeps; action: string; value: string }) {
  const { spec, phase: id, phaseVersion, row, actor, evidence } = phase;
  const { action, value, deps } = input;
  const tick = action === "tick";
  if (tick) {
    const task = row.tasks.find(t => t.id === value);
    if (phase.row.tasks.filter(t => t.id === value).length !== 1 || !task || task.done || task.gate || isGateItem(task.text) || !isDeepStrictEqual(row.handoff, phase.before.handoff)
      || !(await publishCode(step, request, phase.lane)).ok) return keep;
  } else if (action !== "note" || noteBody(value) !== value || !phase.changes.length
    || !isDeepStrictEqual(row.handoff, phase.before.handoff)) return keep;
  const operation = { spec, phase: id, phaseVersion, expected: request.expected, generation: step.generation };
  const change = tick ? { action: "tick", task: value } as const : { action: "note", note: value } as const;
  const result = await managedBoard(step.cwd, { ...operation, ...change }, deps);
  if (!result.ok) return result;
  const tip = phase.port.fetchTip();
  if (result.value.kind !== "landed" || tip.kind !== "at" || tip.sha !== result.value.sha
    || !isDeepStrictEqual(result.attemptedBy, actor) || !step.current()) return keep;
  const after = readRecordSnapshot(phase.port, tip.sha);
  const saved = after.ok && readWritablePlan(after.value, spec)?.phases.find(p => p.id === id);
  if (!saved) return keep;
  if (!tick) return saved.handoff?.note === value && isDeepStrictEqual(saved.handoff.actor, actor)
    ? { ok: true, value: "Note saved." } as const : keep;
  const task = saved.tasks.find(t => t.id === value);
  return task?.done && task.evidence === evidence && isDeepStrictEqual(task.doneBySession, actor)
    ? { ok: true, value: "Recorded " + value } as const : keep;
}

async function finish(step: WorkerStep, phase: Phase, request: HandoffRequest) {
  const { git } = step;
  const { row, actor, head } = phase;
  const body = git.out(["log", "-1", "--format=%B", head]);
  const footer = body.ok && completedFooter(body.value);
  if (!footer || !body.ok || !body.value.startsWith("[handoff] " + phase.spec + ":") || !phase.changes.length
    || !phaseDocDone(row) || !row.handoff || !isDeepStrictEqual(row.handoff.actor, actor)) return keep;
  const sent = phase.lane ? await step.publishLane(step, phase.lane, request) : await sendGroup(step, request);
  if (!sent.ok) return sent;
  if (!await step.release(step, sent.value)) return keep;
  return { ok: true, value: "Committed " + head + "\n" + footer + "\nHanded off." } as const;
}

async function sendGroup(step: WorkerStep, request: HandoffRequest): Promise<Result<PublishedHandoff>> {
  const { cwd, git, marker, ownership, generation } = step;
  const sent = await withWorkspaceLease(cwd, ownership.runner, async verify => {
    const ctx = { git, dir: cwd, claims: claimDeps(ownership, verify, request), request };
    const destination = prepareSend(ctx);
    if (!destination || destination.publish || !await step.active()) return keep;
    const file = marker + ".publication";
    const text = JSON.stringify({ handle: step.handle, request });
    return sendPhase(ctx, generation, destination, { file, text, current: async intent =>
      isDeepStrictEqual(intent.request, request) && readIfPresent(file) === text && await step.active() && step.current() });
  });
  return sent.ok ? { ok: true, value: { request, board: step.tip, main: step.base.head } } : sent;
}

export async function runWorkerStep(step: WorkerStep, args: readonly string[], env: Env): Promise<Result<string>> {
  const target = step.handle.reservation.target;
  const [command, action, spec, id, value] = args;
  const finishRequest = command === "handoff" && action === target.spec && spec === target.id && args.length === 3;
  const take = command === "claim" && action === "take" && args.length === 4;
  const edit = command === "phase" && (action === "tick" || action === "note") && args.length === 5 && value;
  const local = command === "worker" && step.bounded;
  if (!finishRequest && ((!take && !edit && !local) || spec !== target.spec || id !== target.id)) return keep;
  const phase = await phaseOf(step);
  if (!phase || step.handle.reservation.target.kind !== "execute") return keep;
  const deps = boardDeps(step, env);
  if (take) return startWork(step, phase, deps);
  if (!phase.view.version(sessionDocPath(step.handle.session))) return keep;
  const expected = await previewOwnership(step.cwd, { action: "release", spec: target.spec, phase: target.id }, step.ownership);
  if (!expected.ok || !expected.value.local || !expected.value.remote || expected.value.local.claim.branch !== step.branch) return keep;
  const request = handoff(step, phase, expected.value);
  if (local) return checkWorkerFiles(step, request, args);
  if (finishRequest) return finish(step, phase, request);
  if (!action || !value) return keep;
  return progress(step, phase, request, { action, value, deps });
}
