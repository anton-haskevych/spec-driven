import type { SpecState } from "../core/spec-state";
import { describeHolder, findTree, treeHolder, type TreeHolder } from "../trees/find";
import { sameSession } from "../runtime/identity";
import { sessionLabel } from "../sessions/label";
import { ownerOf } from "../workspaces/owner";
import { runtimeHolderName } from "./runtime-flight";
import type { BoardView, ObservedBoard } from "./observed";
import { prTreeName } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { PhaseActivity } from "./activity";
import type { BoardInputs } from "./inputs";
import type { Target } from "./model";

export interface TreeTarget {
  target: Target;
  // describeHolder text: another session works in the group's tree.
  busy?: string;
}

const NO_SESSIONS = { ok: false, reason: "--local" } as const;

// Every phase of one PR group runs in the group's one tree, never a tree per phase.
export function treeTarget(state: SpecState, phaseId: string, inputs: BoardView, activity: ReadonlyMap<string, PhaseActivity>): TreeTarget {
  const spec = state.spec.name;
  const prGroup = state.phases.find((phase) => phase.id === phaseId)?.edges.pr;
  const name = prTreeName(spec, prGroup ?? DEFAULT_PR_GROUP);
  const phases = state.phases.filter((phase) => phase.edges.pr === prGroup).map((phase) => phase.id);
  const tree = findTree(name, { spec, phases }, { worktrees: inputs.workspaces, claims: inputs.claims, activity, defaultBranch: inputs.base.branch });
  return tree ? workspaceTarget(tree.path, inputs) : { target: { newWorktree: name.folder } };
}

export function workspaceTarget(path: string, inputs: BoardView): TreeTarget {
  const holder = "snapshot" in inputs ? observedHolder(path, inputs) : managedHolder(path, inputs);
  return { target: { workspace: path }, ...(holder ? { busy: describeHolder(holder) } : {}) };
}

function managedHolder(path: string, inputs: BoardInputs): TreeHolder | undefined {
  const sessions = inputs.sessions === "local" ? NO_SESSIONS : inputs.sessions;
  const view = { sessions, claims: inputs.claims, worktreePaths: inputs.workspaces.map((workspace) => workspace.path), ownSessionId: inputs.ownSessionId };
  return treeHolder(path, view);
}

function observedHolder(path: string, { claims, snapshot, own, worktreePaths }: ObservedBoard): TreeHolder | undefined {
  const held = claims.find(({ claim, status }) => (status === "live" || status === "unknown")
    && claim.workspace === path && (!own || !sameSession(claim.ref, own)));
  if (held) return { kind: "claim", spec: held.claim.spec, phase: held.claim.phase, who: runtimeHolderName(held) };
  const other = snapshot.sessions.find(({ status, ref, cwd }) => status === "busy"
    && (!own || !sameSession(ref, own)) && ownerOf(cwd, worktreePaths) === path);
  return other ? { kind: "mid-task", who: sessionLabel(other.name, other.ref.id) } : undefined;
}
