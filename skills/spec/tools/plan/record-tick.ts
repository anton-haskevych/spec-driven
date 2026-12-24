import { uncommitted } from "../workspaces/changes";
import { isGateItem } from "../core/gate";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { isJournalPath } from "../core/spec-folders";
import { checkEvidence, type TickRequest } from "../phases/tick";
import { branchToPush, pathsOutsideSpecDocs } from "../publish/push";
import type { PhaseDoc, Task } from "./docs/phase-doc";
import { waitsForRelease } from "./docs/release-checks";
import { taskCommit } from "./docs/task-evidence";
import { closedBySameSession, closedLine, findTask, tickPlan, type TickIntent, type TickSeen } from "./ops/tick";
import type { PhaseOutcome } from "./phase-writer";
import { NO_ORIGIN, saveRecordChange, storeRefusal, type RecordWorld, type RecordWrite } from "./record-send";
import type { JoinedPlan } from "./state-source";
import { crewId } from "../runtime/identity";
import { lostPhaseOf } from "../sessions/phase-folders";
import { fromHub } from "../workspaces/clone-hub";
import { pushGateOn } from "./push-hold";
import { approvalEvidence, approvalOf } from "../questions/gate";
import { answererOf } from "../questions/who";

type TickBase = Omit<TickIntent, "evidence">;

const SHA = /^([0-9a-f]{7})[0-9a-f]{33}\b/;

// A code task is done by the commit in this folder, which leaves before the tick does. A task phase's item or a Gate: item
// carries the evidence it was given instead.
export async function recordTick(world: RecordWorld, spec: string, joined: JoinedPlan, request: TickRequest): Promise<PhaseOutcome> {
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  const { actor } = world, lost = actor && fromHub(world.git, (hub, project) => lostPhaseOf(hub, project, crewId(actor.ref), { spec, phase: request.phase }));
  if (lost) return { kind: "refused", reason: `${lost}.` };
  const found = findTask(joined, request.phase, request.selector);
  if (!found) return { kind: "invalid", reason: unknownTask(spec, joined, request) };
  const { phase, task } = found;
  const by = world.actor ? { session: world.actor.ref.id, actor: world.actor } : {};
  const base: TickBase = { spec, phase: phase.id, task: task.id, text: task.text, at: world.now.toISOString(), tree: world.tree, ...by };
  if (task.done) return doneAlready(task, base, request.commit);
  if (task.gate || isGateItem(task.text)) return tickGate(world, joined, base, task, request.evidence);
  if (!phase.code) {
    const problem = checkEvidence({ id: phase.id, code: phase.code }, task.text, request.evidence);
    if (problem !== undefined || request.evidence === undefined) return { kind: "invalid", reason: problem ?? `${task.id} needs --evidence` };
    return send(world, { ...base, evidence: request.evidence }, "");
  }
  if (phase.id !== request.phase && waitsForRelease(phase))
    return { kind: "refused", reason: `${task.id} is now in phase ${phase.id}, which waits for a release. Tick it there once the release is verified.` };
  return tickCommit(world, base, request.evidence, request.commit);
}

// A Gate: task pushes nothing. Its evidence is the approval given now, recorded as its answered gate question,
// or the answer its gate question already holds.
function tickGate(world: RecordWorld, joined: JoinedPlan, base: TickBase, task: Task, evidence: string | undefined): Promise<PhaseOutcome> | PhaseOutcome {
  if (evidence === undefined) {
    const approval = approvalOf(joined, base.phase, task.id);
    if (!approval) return { kind: "invalid", reason: `"${task.text}" records an approval; answer its gate question (phase unpark) or tick it with --evidence "<who approved, when>"` };
    return send(world, { ...base, evidence: approvalEvidence(approval) }, "");
  }
  const problem = checkEvidence({ id: base.phase, code: true }, task.text, evidence);
  if (problem !== undefined) return { kind: "invalid", reason: problem };
  return send(world, { ...base, evidence, approval: { text: evidence, by: answererOf(world.git), at: base.at } }, "");
}

async function tickCommit(world: RecordWorld, base: TickBase, note: string | undefined, named?: string): Promise<PhaseOutcome> {
  if (!world.defaultBranch) return { kind: "refused", reason: "Can't tell the default branch (no origin/HEAD, no gh), so nobody knows where the commit goes." };
  const branch = branchToPush(world.git, world.defaultBranch);
  const head = named !== undefined && branch.ok ? commitOnBranch(world.git, named, branch.value) : world.git.out(["rev-parse", "HEAD"]);
  if (!branch.ok) return { kind: "refused", reason: `This commit can't be pushed: ${branch.reason}.` };
  if (!head.ok) return { kind: "refused", reason: head.reason };
  const intent = { ...base, evidence: `${head.value} on origin/${branch.value}${note ? ` · ${note}` : ""}`, unpushed: true };
  return send(world, intent, unsavedCode(world.git), branch.value);
}

function unsavedCode(git: RecordWorld["git"]): string {
  const edits = uncommitted(git);
  if (!edits.ok) return ` · whether this folder has more edits can't be read (${edits.reason})`;
  const count = pathsOutsideSpecDocs(edits.value.paths).filter((path) => !isJournalPath(path)).length;
  return count ? ` · ${count} edited ${count === 1 ? "file is" : "files are"} not in this commit` : "";
}

// Whoever sends the tick gives back a commit that the branch lacks. Here it can still be said at once.
function commitOnBranch(git: Git, named: string, branch: string): Result<string> {
  const commit = git.out(["rev-parse", "--verify", "-q", "--end-of-options", `${named}^{commit}`]);
  if (!commit.ok) return { ok: false, reason: `There is no commit ${named} in this clone.` };
  const isThere = ["HEAD", `refs/remotes/origin/${branch}`].some((tip) => git.run(["merge-base", "--is-ancestor", commit.value, tip]).code === 0);
  return isThere ? commit : { ok: false, reason: `${commit.value.slice(0, 7)} is not on ${branch} yet. Bring it there first.` };
}

// `branch`: where the commit goes. When that one ended with a release, the session hears it now. A closed one only waits.
async function send(world: RecordWorld, intent: TickIntent, tail: string, branch?: string): Promise<PhaseOutcome> {
  let seen: TickSeen | undefined, waits = "";
  const plan = tickPlan(intent, (each) => (seen = each));
  const written = await saveRecordChange(world, "tick", intent, (view) => {
    const hold = branch === undefined ? undefined : pushGateOn(view)(branch);
    if (hold?.movedTo) return { refused: `${hold.reason}. Then tick again.` };
    waits = hold ? ` · it waits: ${hold.reason}` : "";
    return plan(view);
  });
  return written ? outcomeOf(written, seen, intent, tail + waits) : NO_ORIGIN;
}

function outcomeOf(written: RecordWrite, seen: TickSeen | undefined, intent: TickIntent, tail: string): PhaseOutcome {
  switch (written.kind) {
    case "saved":
      return { kind: "saved", line: seen?.kind === "ticked" ? tickedLine(seen, intent, tail) : `tick: ${intent.task} done` };
    case "unchanged":
      return { kind: "unchanged", line: `tick: ${intent.task} is already done (${evidenceLabel(seen?.kind === "already" ? seen.task.evidence : intent.evidence)})` };
    default:
      return storeRefusal(written, "tick again");
  }
}

function tickedLine(seen: Extract<TickSeen, { kind: "ticked" }>, intent: TickIntent, tail: string): string {
  const moved = seen.phase === intent.phase ? "" : ` · ${seen.task} is now in phase ${seen.phase}`;
  const line = `tick: phase ${seen.phase} · ${seen.task} done (${evidenceLabel(intent.evidence)})${moved}${tail}`;
  return seen.phaseComplete ? `${line}\nPhase ${seen.phase} complete — run update.md → Close the phase` : line;
}

// A branch is read again by whoever goes on with it. The commit that closed a task then is no news.
function doneAlready(task: Task, base: TickBase, named: string | undefined): PhaseOutcome {
  const isSameCommit = named !== undefined && taskCommit(task)?.startsWith(named);
  if (isSameCommit || closedBySameSession(task, base)) return { kind: "unchanged", line: `tick: ${task.id} is already done (${evidenceLabel(task.evidence)})` };
  return { kind: "refused", reason: `${closedLine(task, base.at)}.` };
}

function unknownTask(spec: string, joined: JoinedPlan, request: TickRequest): string {
  const phase: PhaseDoc | undefined = joined.phases.find((each) => each.id === request.phase);
  const open = (phase?.tasks ?? []).filter((task) => !task.done);
  const where = phase ? `phase ${phase.id}` : spec;
  const list = open.length === 0 ? "No open tasks." : `Open tasks:\n${open.map((task) => `${task.id} ${task.text}`).join("\n")}`;
  return `no task "${request.selector}" in ${where}; ${spec} is on the board, where a task is named by its id. ${list}`;
}

function evidenceLabel(evidence: string | undefined): string {
  return (evidence ?? "").replace(SHA, "$1");
}
