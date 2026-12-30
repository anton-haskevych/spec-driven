import type { SpecState } from "../core/spec-state";
import { describeHolder, findTree, treeHolder, treeOnBranch, type TreeHolder } from "../trees/find";
import { sameSession } from "../runtime/identity";
import { sessionLabel } from "../sessions/label";
import { ownerOf } from "../workspaces/owner";
import { runtimeHolderName } from "./runtime-flight";
import type { BoardView, ObservedBoard } from "./observed";
import { specLayout } from "../pr/groups";
import { placeOf } from "../pr/phase-place";
import type { PhaseActivity } from "./activity";
import type { BoardInputs } from "./inputs";
import type { Target } from "./model";

export interface TreeTarget {
  target: Target;
  // describeHolder text: another session works in the group's tree.
  busy?: string;
}

const NO_SESSIONS = { ok: false, reason: "--local" } as const;

// Every phase of one PR group runs in the group's one tree. Setup and check phases have one each.
export function treeTarget(state: SpecState, phaseId: string, inputs: BoardView, activity: ReadonlyMap<string, PhaseActivity>): TreeTarget {
  const spec = state.spec.name;
  const phase = state.phases.find(({ id }) => id === phaseId);
  if (!phase) return { target: { newWorktree: spec } };
  const place = placeOf(state, specLayout(state, inputs.nodes.get(spec)?.specBranch), phase), { name } = place;
  const tree = place.isOwn ? treeOnBranch(name, inputs.workspaces)
    : findTree(name, { spec, phases: place.phases }, { worktrees: inputs.workspaces, claims: inputs.claims, activity, defaultBranch: inputs.base.branch });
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
