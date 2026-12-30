import { heldClaims } from "../claims/held";
import { gitAt } from "../core/git";
import { isOffered } from "../core/people";
import type { Runner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import type { SpecState, PhaseState } from "../core/spec-state";
import { unsavedNotice } from "../crew/left-work";
import type { Assignment } from "../crew/assignment";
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
import { hasUncommittedChanges } from "../trees/uncommitted";
import { uncommitted } from "../workspaces/changes";
import { loadWorkspaces } from "../workspaces/list";

function startupChecks(root: string) {
  const bootstrap = loadSettings(root).gates.bootstrap?.toLowerCase();
  const gates = loadGates(root);
  const required = new Set([...(gates?.has("session-start") ? ["session-start"] : []), ...(bootstrap ? [bootstrap] : [])]);
  const lines = [...required].flatMap(name => {
    const checks = gates?.get(name);
    return checks ? ["Before claim · " + name + " (apply project conditions)", ...checks.map(check => "- " + check)]
      : ["Stop before claim: missing startup gate " + name];
  });
  return { lines, missing: [...required].some(name => !gates?.has(name)) };
}

function freeCheckout(root: string, runner: Runner, state: SpecState, { branch, head, ended }: Assignment) {
  const git = gitAt(root, runner);
  const trees = loadWorkspaces(git);
  if (!trees.ok) return false;
  const tree = trees.value.find(t => t.branch === branch);
  if (!tree || tree.prunable || tree.path !== root || tree.head !== head) return false;
  const own = ownSessionId(process.env);
  const sessions = loadLiveSessions(defaultClaudeHome(), psProcStarts(runner), own);
  if (!sessions.ok) return false;
  const claims = heldClaims(git, { own, sessions, baseStates: new Map([[state.spec.name, state]]) });
  const view = { sessions, claims, worktreePaths: trees.value.map(t => t.path), ownSessionId: own, ended };
  return !treeHolder(root, view, () => hasUncommittedChanges(root, runner));
}

async function verified(root: string, runner: Runner, worker: Assignment, plans: PlanSource, state: SpecState, phase: PhaseState) {
  const name = state.spec.name;
  if (!worker.ofSpecCrew || worker.cwd !== root || worker.phase !== phase.id || worker.spec !== name
    || !worker.progress || plans.record.kind !== "read" || !plans.record.live
    || worker.progress !== phaseProgress(plans.published ?? plans, name, phase.id)) return false;
  const spec = plans.joined(name)?.spec;
  if (!spec?.specBranch || !isOffered(spec.owner, worker.person)) return false;
  const layout = specLayout(state, spec.specBranch);
  const assigned = (layout.ownPlaces.get(phase.id) ?? layout.groups.get(phase.edges.pr ?? "default"))?.branch;
  if (!assigned || assigned !== worker.branch || !freeCheckout(root, runner, state, worker)) return false;
  const branch = defaultBranch(root, runner);
  if (!branch) return false;
  const base = boardBase(gitAt(root, runner), branch, "a join");
  if (!base.ok) return false;
  const folders = base.value.docs.named(name);
  if (folders.length !== 1 || !folders[0]) return false;
  const progress = folders[0].read("progress.md");
  return progress?.split(/\r?\n/).includes(bannerLine(spec.joinedAt.slice(0, 10))) === true;
}

// After the claim the edits in this folder are the worker's own.
function leftEdits(root: string, runner: Runner, { hasClaimed }: Assignment) {
  if (hasClaimed) return;
  const edits = uncommitted(gitAt(root, runner));
  return { stopped: !edits.ok, line: edits.ok ? unsavedNotice(edits.value.paths) : "Stop: " + edits.reason };
}

export async function workerStartup(root: string, runner: Runner, worker: Assignment, plans: PlanSource, state: SpecState, phase: PhaseState) {
  const problem = sourceProblem(root, plans, state.spec.name);
  const current = !problem && await verified(root, runner, worker, plans, state, phase);
  const owner = plans.fields(state.spec.name)?.owner;
  const ownerChanged = owner && !isOffered(owner, worker.person);
  const edits = leftEdits(root, runner, worker);
  const checks = startupChecks(root);
  const text = [
    problem && "Stop: " + problem,
    "Assigned checkout: " + root + (owner ? " · owner " + owner : ""),
    ownerChanged ? "Stop: the assigned owner changed." : undefined,
    current ? "Verified placement and enrollment. Skip trees place and join."
      : "Use normal placement and join for outstanding setup.",
    edits?.line,
    "Next: resolve required reads and startup checks before claiming eligible work. Keep completed steps on refresh.",
    ...checks.lines,
  ].filter(Boolean).join("\n");
  return { text, stopped: Boolean(problem || ownerChanged || edits?.stopped || checks.missing) };
}
