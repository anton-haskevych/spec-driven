import { lstatSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fullCommit } from "../core/commit";
import { checkoutPaths, gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { recordedCommit } from "../plan/docs/task-evidence";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { aboutOf } from "../questions/question-doc";
import { sameSession } from "../runtime/identity";
import type { Agent } from "../sessions/agents";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { matchesAcquisition } from "./claim-recovery";
import type { CloseOut, Publication } from "./close-out";
import type { LaneTarget } from "./lane-close-out";
import { participant } from "./machine-participants";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { LaunchedEntry } from "./run-state";
import { verifyPublication } from "./verified-handoff";
import { observedMessage } from "./worker-followup";
import type { WorkerReservation } from "./worker-ownership";
import { recoveryProblem } from "./worker-progress";

// The overseer attests the clean tip and successful unforced removal from
// independent evidence. Never infer either from absence or from origin.
export interface PruneEvidence {
  root: string;
  job: string;
  head: string;
}

interface Execution {
  row: ReservedWorker;
  lane: LaneTarget;
  plans: PlanSource;
  entry: LaunchedEntry;
  runner: Runner;
  agent: Agent;
}

function stillAbsent(git: Git, r: WorkerReservation, branch: string) {
  try {
    if (lstatSync(r.cwd, { throwIfNoEntry: false }) || realpathSync.native(dirname(r.cwd)) !== dirname(r.cwd)) return false;
    const trees = loadProtectedWorkspaces(git);
    if (!trees.ok || trees.value.some(t => t.path === r.cwd || t.branch === branch)) return false;
    const ref = git.run(["show-ref", "--verify", "--quiet", "refs/heads/" + branch]);
    if (ref.code !== 1 || ref.stderr) return false;
    const local = participant(r.repository, false);
    return !!local && !local.claims.some(({ claim }) => claim.workspace === r.cwd || claim.branch === branch)
      && !local.workers.map(reservationOf).some(w => w.launchKey !== r.launchKey && (w.cwd === r.cwd || w.checkout?.branch === branch));
  } catch { return false; }
}

export function prunedExecution({ root, job, head }: PruneEvidence, input: Execution): CloseOut {
  const { row, lane, plans, agent, entry, runner } = input;
  const missing = (reason: string): CloseOut => ({ kind: "missing", missing: [reason] });
  if (row.state !== "owned" || row.handle.session.source.runtime !== "codex" || job !== entry.id
    || agent.state !== "done" || observedMessage(row.handle) === null)
    return missing("original completed worker unverified");
  const { reservation: r, session } = row.handle;
  const { target, checkout } = r;
  const git = gitAt(root, runner);
  const paths = checkoutPaths(git);
  if (paths?.top !== root || paths.common !== r.repository || !checkout || target.kind !== "execute"
    || r.run !== "run-" + target.spec + ".md" || !matchesAcquisition(git, row))
    return missing("original execution claim receipt unverified");
  const plan = plans.joined(target.spec);
  const phase = plan?.phases.find(p => p.id === target.id);
  if (!phase?.code || !phaseDocDone(phase) || phase.retired || phase.deployed || plans.pending
    || plan?.questions?.some(q => aboutOf(q.about)?.phase === target.id && !q.answer))
    return missing("completed published phase unverified");
  const commits = phase.tasks.filter(t => !t.gate);
  if (!commits.some(t => t.doneBySession && sameSession(t.doneBySession.ref, session)
    && t.doneAt && Date.parse(t.doneAt) >= Date.parse(entry.at)))
    return missing("no recorded work by this execution");
  if (!stillAbsent(git, r, checkout.branch)) return missing("worker checkout or branch present, reused or unverifiable");
  const problem = recoveryProblem(git, r, plans, false, root);
  if (problem) return missing(problem);
  const contains = (sha: string | undefined) => !!sha && fullCommit(sha)
    && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", sha, head]).code === 0;
  if (!contains(checkout.head) || !commits.every(t => contains(recordedCommit([t]))))
    return missing("removed tip does not contain the original checkout and recorded task commits");
  const publication: Publication = { head, pruned: true };
  const errors = verifyPublication({ git, row, runner, plans, lane, cwd: root }, publication);
  if (errors.length) return { kind: "missing", missing: errors };
  if (!stillAbsent(git, r, checkout.branch)) return missing("checkout or branch changed during verification");
  return { kind: "ok", publication, lane: true, report: "verified pruned execution at " + head };
}
