import { join } from "node:path";
import { heldClaims } from "../claims/held";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import { isOffered } from "../core/people";
import { defaultBranch, type Runner } from "../core/run";
import { findSpecs } from "../core/spec-folders";
import type { SpecState, PhaseState } from "../core/spec-state";
import { endedWorkers } from "../crew/closed-work";
import { tookClaim } from "../crew/claim-state";
import { closedLaunches } from "../crew/gather-liveness";
import { unsavedNotice } from "../crew/left-work";
import { runFileName } from "../crew/deps";
import type { WorkerReservation } from "../crew/worker-ownership";
import { phaseProgress } from "../crew/worker-progress";
import { bannerLine } from "../plan/banner";
import { boardBase } from "../plan/board-base";
import { sourceProblem, type PlanSource } from "../plan/read-plans";
import { loadGates } from "../playbook/gates";
import { loadSettings } from "../playbook/settings";
import { specLayout } from "../pr/groups";
import { defaultClaudeHome, loadLiveSessions } from "../sessions/live";
import { ownSessionId } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import { treeHolder } from "../trees/find";
import { hasUncommittedChanges, unsavedEdits } from "../trees/uncommitted";
import { loadWorkspaces } from "../workspaces/list";

function startupChecks(root: string) {
  const bootstrap = loadSettings(root).gates.bootstrap?.toLowerCase();
  const gates = loadGates(root);
  const required = new Set([...(gates?.has("session-start") ? ["session-start"] : []), ...(bootstrap ? [bootstrap] : [])]);
  return [...required].flatMap(name => {
    const checks = gates?.get(name);
    return checks ? ["Before claim · " + name + " (apply project conditions)", ...checks.map(check => "- " + check)]
      : ["Stop before claim: missing startup gate " + name];
  });
}

function freeCheckout(root: string, runner: Runner, state: SpecState, saved: NonNullable<WorkerReservation["checkout"]>, ended: (sessionId: string) => boolean) {
  const git = gitAt(root, runner);
  const trees = loadWorkspaces(git);
  if (!trees.ok) return false;
  const tree = trees.value.find(t => t.branch === saved.branch);
  if (!tree || tree.prunable || tree.path !== root || tree.head !== saved.head) return false;
  const sessions = loadLiveSessions(defaultClaudeHome(), psProcStarts(runner), undefined, "checkout");
  if (!sessions.ok) return false;
  const claims = heldClaims(git, sessions, new Map([[state.spec.name, state]]));
  const view = { sessions, claims, worktreePaths: trees.value.map(t => t.path), ownSessionId: ownSessionId(process.env), ended };
  return !treeHolder(root, view, () => hasUncommittedChanges(root, runner));
}

async function verified(root: string, runner: Runner, worker: WorkerReservation, plans: PlanSource, state: SpecState, phase: PhaseState) {
  const name = state.spec.name;
  const saved = worker.checkout;
  if (worker.run !== runFileName(name) || worker.cwd !== root || worker.target.id !== phase.id || worker.target.spec !== name
    || !saved?.progress || plans.record.kind !== "read" || !plans.record.live || plans.pending
    || saved.progress !== phaseProgress(plans, name, phase.id)) return false;
  const spec = plans.joined(name)?.spec;
  if (!spec?.specBranch || !isOffered(spec.owner, worker.user)) return false;
  const layout = specLayout(state, spec.specBranch);
  const group = layout.groups.get(phase.edges.pr ?? "default");
  if (!group || group.branch !== saved.branch || !freeCheckout(root, runner, state, saved, endedWorkers(closedLaunches(worker.repository), { spec: name, phase: phase.id }, root))) return false;
  const branch = defaultBranch(root, runner);
  if (!branch) return false;
  const base = await boardBase(gitAt(root, runner), branch, "a join");
  if (!base.ok) return false;
  const folders = findSpecs(base.value.projectDir, name);
  if (folders.length !== 1 || !folders[0]) return false;
  const progress = readTextIfExists(join(folders[0].dir, "progress.md"));
  return progress?.split(/\r?\n/).includes(bannerLine(spec.joinedAt.slice(0, 10))) === true;
}

// After the claim the edits in this folder are the worker's own.
function leftEdits(root: string, runner: Runner, worker: WorkerReservation): string | undefined {
  if (tookClaim(worker)) return;
  const edits = unsavedEdits(root, runner);
  return edits.ok ? unsavedNotice(edits.value.paths) : "Stop: " + edits.reason;
}

export async function workerStartup(root: string, runner: Runner, worker: WorkerReservation, plans: PlanSource, state: SpecState, phase: PhaseState) {
  const problem = sourceProblem(root, plans, state.spec.name);
  const current = !problem && await verified(root, runner, worker, plans, state, phase);
  const owner = plans.fields(state.spec.name)?.owner;
  return [
    problem && "Stop: " + problem,
    "Assigned checkout: " + root + (owner ? " · owner " + owner : ""),
    owner && !isOffered(owner, worker.user) ? "Stop: the assigned owner changed." : undefined,
    current ? "Verified placement and enrollment. Skip trees place and join."
      : "Use normal placement and join for outstanding setup.",
    leftEdits(root, runner, worker),
    "Next: resolve required reads and startup checks before claiming eligible work. Keep completed steps on refresh.",
    ...startupChecks(root),
  ].filter(Boolean).join("\n");
}
