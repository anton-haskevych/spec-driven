import { approvalTask } from "../../core/gate";
import { ago } from "../../board/cells";
import { allTasksDone, countTasks } from "../../core/phase-entry";
import { isPlainObject } from "../../record/document";
import type { RecordPlan } from "../../record/write";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import { waitsForRelease } from "../docs/release-checks";
import { phaseDocPath } from "../kinds";
import { readWritablePlan, type JoinedPlan } from "../state-source";
import { approvalOps, approvalEvidence, approvalOf } from "../../questions/gate";
import type { QuestionAnswer } from "../../questions/question-doc";
import { sameSource } from "../../runtime/identity";
import { CLAUDE_CODE_SOURCE, readActor, sameActor, type SessionActor } from "../../sessions/session-doc";

// What a tick asks for, as it is queued: `at` is the tick's time, so a refusal's "4m ago" never depends on
// when the plan ran.
export interface TickIntent {
  spec: string;
  phase: string;
  task: string;
  evidence: string;
  // The task as the session read it: the same id can come to mean something else before a queued tick is sent.
  text?: string;
  at: string;
  session?: string;
  actor?: SessionActor;
  tree: string;
  unpushed?: boolean;
  // A Gate: task approved at the tick: recorded as its answered gate question in the same write.
  approval?: QuestionAnswer;
}

export type TickSeen = { kind: "ticked"; phase: string; task: string; phaseComplete: boolean } | { kind: "already"; phase: string; task: Task };

export function tickAuthor(actor: SessionActor | undefined): Pick<TickIntent, "session" | "actor"> {
  return actor ? { session: actor.ref.id, actor } : {};
}

const PUSHED_COMMIT = /^([0-9a-f]{40}) on origin\/(\S+)/;

export function pushedCommit(evidence: string): { sha: string; branch: string } | undefined {
  const [, sha, branch] = PUSHED_COMMIT.exec(evidence) ?? [];
  return sha && branch ? { sha, branch } : undefined;
}

// A commit closes code work. It says nothing about a release check, even when the task was code when it was made.
function obligationProblem(plan: JoinedPlan, phase: PhaseDoc, task: Task, tick: TickIntent): string | undefined {
  if (pushedCommit(tick.evidence) && (!phase.code || (phase.id !== tick.phase && waitsForRelease(phase))))
    return `${task.id} is now in phase ${phase.id}, which a commit can't close; tick it there with --evidence "<what was checked, when>"`;
  if (tick.text !== undefined && tick.text !== task.text) return `${task.id} now reads "${task.text}"; check the work against that, then tick it again`;
  if (approvalTask(task)) {
    if (tick.phase !== phase.id) return `approval ${task.id} moved to phase ${phase.id}; confirm it there`;
    const approved = approvalOf(plan, phase.id, task.id);
    if (approved && tick.approval && approved.answer?.text !== tick.evidence)
      return `${task.id} has a different recorded answer; review it before ticking again`;
    const expected = tick.approval?.text ?? (approved && approvalEvidence(approved));
    if (!expected || expected !== tick.evidence) return `${task.id} requires its own approval`;
  } else if (tick.approval) return `${task.id} is not an approval`;
  else if (phase.code && !pushedCommit(tick.evidence)) return `${task.id} in phase ${phase.id} now requires a pushed commit`;
  return undefined;
}

const FULL_SHA = /^[0-9a-f]{40}\b/;

// Planned against each fresh tip: a task closed meanwhile by someone else refuses, one this session closed is
// unchanged. Ids stay with a task that moved, so the named phase is only where to look first.
export function tickPlan(intent: TickIntent, see: (seen: TickSeen) => void = () => {}): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, intent.spec);
    if (!plan) return { refused: `${intent.spec} is not on the board` };
    const found = findTask(plan, intent.phase, intent.task);
    if (!found) return { refused: `no task ${intent.task} in ${intent.spec}` };
    const { phase, task } = found;
    if (task.done && closedBySameSession(task, intent)) {
      see({ kind: "already", phase: phase.id, task });
      return { unchanged: true };
    }
    if (task.done) return { refused: closedLine(task, intent.at) };
    const problem = obligationProblem(plan, phase, task, intent);
    if (problem) return { refused: problem };
    const tasks = phase.tasks.map((each) => (each.id === task.id ? closeTask(each, intent) : each));
    see({ kind: "ticked", phase: phase.id, task: task.id, phaseComplete: allTasksDone(countTasks(tasks)) });
    const approval = intent.approval ? approvalOps(plan, phase.id, task, intent.approval) : [];
    return { ops: [{ op: "update", path: phaseDocPath(intent.spec, phase.id), patch: { tasks } }, ...approval], message: `record: tick ${intent.spec} ${task.id}` };
  };
}

export function findTask(plan: JoinedPlan, phaseId: string, taskId: string): { phase: PhaseDoc; task: Task } | undefined {
  const named = plan.phases.filter((phase) => phase.id === phaseId);
  for (const phase of [...named, ...plan.phases.filter((phase) => phase.id !== phaseId)]) {
    const task = phase.tasks.find((each) => each.id === taskId);
    if (task) return { phase, task };
  }
  return undefined;
}

export function closedLine(task: Task, at: string): string {
  const commit = shortEvidence(task.evidence);
  if (!task.doneAt || !task.doneIn) return `${task.id} was already closed${commit ? ` (${commit})` : ""}`;
  return `${task.id} was closed ${ago(new Date(task.doneAt), new Date(at))} ago by the session in tree ${task.doneIn}${commit ? ` (${commit})` : ""}`;
}

export function shortEvidence(evidence: string | undefined): string | undefined {
  return evidence && FULL_SHA.test(evidence) ? evidence.slice(0, 7) : evidence;
}

// Without a session id, the same tree and the same commit stand in for "this session".
export function closedBySameSession(task: Task, by: { session?: string; actor?: SessionActor; tree: string; evidence?: string }): boolean {
  if (task.doneBySession) return !!by.actor && sameActor(task.doneBySession, by.actor);
  if (by.actor && !sameSource(by.actor.ref.source, CLAUDE_CODE_SOURCE)) return false;
  if (by.session !== undefined) return task.doneBy === by.session;
  return task.doneIn === by.tree && (by.evidence === undefined || task.evidence === by.evidence);
}

export function closeTask(task: Task, intent: Pick<TickIntent, "session" | "actor" | "at" | "tree" | "evidence" | "unpushed">): Task {
  const { unpushed: _wasQueued, doneBy: _by, doneBySession: _actor, ...open } = task;
  return {
    ...open,
    done: true,
    evidence: intent.evidence,
    doneAt: intent.at,
    ...(intent.session ? { doneBy: intent.session } : {}),
    ...(intent.actor ? { doneBySession: intent.actor } : {}),
    doneIn: intent.tree,
    ...(intent.unpushed ? { unpushed: true } : {}),
  };
}

// Unsent changes come back as JSON; a malformed one plans nothing rather than a guess.
export function readTickIntent(args: unknown): TickIntent | undefined {
  if (!isPlainObject(args)) return undefined;
  const text = (key: string) => (typeof args[key] === "string" && args[key] !== "" ? args[key] : undefined);
  const [spec, phase, task, evidence, at, tree] = ["spec", "phase", "task", "evidence", "at", "tree"].map(text);
  if (!spec || !phase || !task || !evidence || !at || !tree) return undefined;
  const { session, unpushed } = args;
  const actor = readActor(args.actor);
  if (args.actor !== undefined && (!actor || actor.ref.id !== session)) return undefined;
  if ((session !== undefined && (typeof session !== "string" || !session || session.trim() !== session)) || (unpushed !== undefined && typeof unpushed !== "boolean")) return undefined;
  const approval = readApproval(args.approval);
  if (approval === null) return undefined;
  const wording = text("text");
  if (args.text !== undefined && wording === undefined) return undefined;
  return { spec, phase, task, evidence, at, tree, ...(wording === undefined ? {} : { text: wording }), ...(session === undefined ? {} : { session }), ...(actor ? { actor } : {}), ...(unpushed === undefined ? {} : { unpushed }), ...(approval ? { approval } : {}) };
}

// null: present but malformed.
function readApproval(value: unknown): QuestionAnswer | undefined | null {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) return null;
  const { text, by, at } = value;
  return typeof text === "string" && typeof by === "string" && typeof at === "string" && text && by && at ? { text, by, at } : null;
}
