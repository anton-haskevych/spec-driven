import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import type { ReviewCheck } from "./author-review-check";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import type { runReviewBridge, ReviewBridgePorts } from "./review-bridge";
import type { ReviewCheckpoint } from "./review-checkpoint";
import { committedReview, type ReviewRecord } from "./review-commit";
import type { ReviewEntry } from "./review-entry";
import { coversRethinks, reviewDecisions } from "./review-entry-decisions";
import { readDelegate, reviewerTurns, type Task } from "./review-entry-native";
import { history } from "./review-history";
import { panelWitness } from "./review-witness";
import { verifyReviewOrder } from "./review-order";
import { verdict } from "./reviewer-receipts-native";

type Reports = Parameters<ReviewBridgePorts["synthesize"]>[0];
type Next = { kind: "delegate"; tasks: Task[] } | { kind: "verify-council" | "synthesize" }
  | { kind: "decision"; question: string } | { kind: "blocked" };
export type Review = Reports & { rows: string[]; orientation?: string } & (
  | { ok: true; kind: "committed"; value: string }
  | ({ ok: false; reason: string } & Next)
);

interface Replay {
  rpc: ProbeRpc;
  check: ReviewCheck;
  runner: Runner;
  checkpoint?: ReviewCheckpoint;
  recovered?: string;
  endpoint: string;
  reservationCurrent(): boolean;
  current(): Promise<boolean>;
  bridge(ports: ReviewBridgePorts): ReturnType<typeof runReviewBridge>;
  save(draft: ReviewRecord): Result<string>;
}

const pending = { ok: false, reason: "Review pending. Continue in this reviewer thread." } as const;

async function panelEvidence(step: ReviewEntry, pickup: Pickup, local: Replay) {
  const { rpc, check, checkpoint, recovered, runner } = local;
  let written = recovered;
  check.stage = "reviewer-history";
  const turns = await reviewerTurns(rpc, pickup);
  const decisions = reviewDecisions(pickup, turns, !!checkpoint);
  const observed = new Map<Task, Awaited<ReturnType<typeof readDelegate>>>();
  async function unchanged() {
    check.stage = "decisions";
    await decisions.verify(rpc);
    if (!await local.current()) return false;
    check.stage = "reviewer-history";
    if (!isDeepStrictEqual(await reviewerTurns(rpc, pickup), turns)) return false;
    check.stage = "delegate-recheck";
    for (const [task, reply] of observed) {
      if (!isDeepStrictEqual(reply, await readDelegate(rpc, pickup, task, step.assignments[task.task_name]!))) return false;
    }
    if (checkpoint) await verifyReviewOrder(rpc, pickup, step.assignments);
    check.stage = "panel";
    return !checkpoint || (checkpoint.current() && local.reservationCurrent());
  }
  const verifyFindings = checkpoint && (async () => {
    const draft = step.synthesis?.commit;
    if (!written || !draft) return false;
    const witness = pickup.publishedPlan && await panelWitness(rpc, pickup, await history(rpc, pickup, pickup.successor!, "owner"));
    if (!await unchanged()) return false;
    checkpoint.answers(decisions.rows, true);
    checkpoint.verifyFindings(pickup, written, draft, [turns, decisions.rows]);
    if (witness) checkpoint.delivery(pickup, written, witness, true);
    const record = committedReview(pickup, runner, written, "applied");
    return record.ok && isDeepStrictEqual(record.value, draft) && local.reservationCurrent() && checkpoint.current();
  });
  async function commit(draft: ReviewRecord) {
    checkpoint?.answers(decisions.rows, true);
    if (!await unchanged()) return check.refusal();
    const saved = local.save(draft);
    if (!saved.ok) return saved;
    written = saved.value;
    checkpoint?.recordFindings(pickup, written, draft, [turns, decisions.rows]);
    return await unchanged() ? saved : check.refusal();
  }
  return { observed, decisions, unchanged, verifyFindings, commit };
}

type Evidence = Awaited<ReturnType<typeof panelEvidence>>;

function delegation(step: ReviewEntry, pickup: Pickup, local: Replay, evidence: Evidence) {
  const { checkpoint, rpc } = local;
  const { decisions, observed } = evidence;
  const tasks: Task[] = [];
  const reported = new Map<string, string>();
  let batch = 0;
  function issue() {
    for (const task of tasks) checkpoint?.issue(task, step.slots.slice(0, batch), decisions.rows);
  }
  return {
    tasks, reported, issue,
    async capacity() { return step.slots[batch++] ?? null; },
    async delegate(task: Task) {
      const assignment = step.assignments[task.task_name];
      if (assignment === undefined) {
        // The panel settles the entire batch on rejection and stops before
        // another batch. Only these unassigned seats can become new tasks.
        tasks.push(task);
        throw Error("Awaiting native assignment");
      }
      const reply = await readDelegate(rpc, pickup, task, assignment);
      checkpoint?.observe(task, step.slots.slice(0, batch), decisions.rows, assignment);
      observed.set(task, reply);
      if (reply.status === "reported") reported.set(task.task_name.replaceAll("_", "-"), reply.text);
      return reply;
    },
  };
}

function verifyVerdicts(snapshot: Reports) {
  return snapshot.reports.filter(r => !r.role.startsWith("council-"))
    .map(({ role, text }) => ({ role, verdict: verdict(text) }));
}

export async function replayPanel(step: ReviewEntry, pickup: Pickup, local: Replay): Promise<Review> {
  const { check, checkpoint, recovered, endpoint } = local;
  const proof = await panelEvidence(step, pickup, local);
  const { decisions, commit, verifyFindings, unchanged } = proof;
  const { tasks, reported, capacity, delegate, issue } = delegation(step, pickup, local, proof);
  const state: { next: Next } = { next: { kind: "blocked" } };
  function ask(stage: "council" | "specialists", snapshot: Reports, questions: string[]) {
    const question = decisions.ask(stage, questions, snapshot);
    checkpoint?.questions(stage, questions, !!question);
    if (question) state.next = { kind: "decision", question };
    return !!question;
  }
  check.stage = "panel";
  const result = await local.bridge({
    recovery: recovered ? { sha: recovered, endpoint } : undefined,
    verifyFindings, commit, capacity, delegate,
    projectCouncil: step.projectCouncil,
    async verifyCouncil(snapshot) {
      checkpoint?.stage("council", snapshot, !step.council);
      if (step.council && ask("council", snapshot, step.council.questions)) return pending;
      if (!step.council?.context) {
        state.next = { kind: "verify-council" };
        return pending;
      }
      return { ok: true, value: step.council.context };
    },
    async synthesize(snapshot) {
      const specialists = verifyVerdicts(snapshot);
      if (step.synthesis && !coversRethinks(specialists, step.synthesis.questions)) return check.refusal();
      checkpoint?.stage("specialists", snapshot, !step.synthesis);
      if (step.synthesis && ask("specialists", snapshot, step.synthesis.questions)) return pending;
      const draft = step.synthesis?.commit;
      if (!draft) {
        state.next = { kind: "synthesize" };
        return pending;
      }
      if (checkpoint && decisions.rows.length && !draft.edits?.some(e => e.path.startsWith("ledger/decision-")))
        return check.refusal();
      return decisions.matches(draft.text) ? { ok: true, value: draft } : check.refusal();
    },
  });
  const evidence = coverage(result, reported, decisions.rows);
  if (result.ok) return { ...evidence, ok: true, kind: "committed", value: result.value };
  if (tasks.length && canIssue(evidence.seats, tasks)) state.next = { kind: "delegate", tasks };
  const { next } = state;
  if (next.kind !== "blocked" && !await unchanged()) return { ...evidence, ...check.refusal(), kind: "blocked" };
  if (next.kind === "delegate") issue();
  if (next.kind === "synthesize" && step.synthesis) checkpoint?.answers(decisions.rows, false);
  return { ...evidence, ...next, ok: false, reason: next.kind === "delegate" ? pending.reason : result.reason };
}

function coverage(result: Awaited<ReturnType<typeof runReviewBridge>>, reported: Map<string, string>, rows: string[]) {
  const { seats, batches } = result;
  const reports = seats.flatMap(({ role, status }) => status === "reported" ? [{ role, text: reported.get(role)! }] : []);
  return { seats, batches, rows, reports };
}

function canIssue(seats: Reports["seats"], tasks: Task[]) {
  const outstanding = new Set(tasks.map(t => t.task_name.replaceAll("_", "-")));
  for (const seat of seats) if (outstanding.has(seat.role)) seat.status = "unavailable";
  return !seats.some(s => s.status === "uncertain");
}
