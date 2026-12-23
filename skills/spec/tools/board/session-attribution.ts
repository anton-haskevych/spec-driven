import { parseLaunchTitle } from "../launch/title";
import { ownerOf } from "../workspaces/owner";
import type { PhaseActivity } from "./activity";
import { splitKey } from "../core/row-key";

interface NamedSession {
  cwd: string;
  name?: string;
}

export interface SessionAttribution<Session> {
  bySpec: Map<string, Session[]>;
  unattributed: Session[];
}

export interface SessionAttributionScope {
  nodes: ReadonlyMap<string, unknown>;
  worktreePaths: readonly string[];
  workspaces: readonly { path: string; isMain: boolean; states: ReadonlyMap<string, unknown> }[];
}

export function attributeSessionWork<Session extends NamedSession>(
  sessions: readonly Session[], inputs: SessionAttributionScope, focusSpecs: ReadonlySet<string>,
  registeredSpec: (session: Session) => string | undefined,
  joinedActivity?: ReadonlyMap<string, PhaseActivity>,
): SessionAttribution<Session> {
  const treeSpecs = singleFocusNonMainTrees(inputs, focusSpecs, joinedActivity);
  const attribution: SessionAttribution<Session> = { bySpec: new Map(), unattributed: [] };
  for (const session of sessions) {
    const tree = ownerOf(session.cwd, inputs.worktreePaths);
    if (tree === undefined) continue;
    const spec = registeredSpec(session) ?? launchedSpec(session, inputs) ?? treeSpecs.get(tree);
    if (spec === undefined || !focusSpecs.has(spec)) attribution.unattributed.push(session);
    else {
      const observed = attribution.bySpec.get(spec) ?? [];
      observed.push(session);
      attribution.bySpec.set(spec, observed);
    }
  }
  return attribution;
}

function launchedSpec(session: NamedSession, { nodes }: SessionAttributionScope): string | undefined {
  const title = session.name === undefined ? undefined : parseLaunchTitle(session.name);
  return title && nodes.has(title.spec) ? title.spec : undefined;
}

function singleFocusNonMainTrees(
  { workspaces }: SessionAttributionScope, focusSpecs: ReadonlySet<string>, joinedActivity?: ReadonlyMap<string, PhaseActivity>,
): Map<string, string> {
  const touched = new Map<string, Set<string>>();
  for (const workspace of workspaces) {
    if (!workspace.isMain) touched.set(workspace.path, new Set([...workspace.states.keys()].filter((spec) => focusSpecs.has(spec))));
  }
  // Joined specs have no per-worktree overlay, so their paths can only come from the record.
  for (const [key, activity] of joinedActivity ?? []) {
    const { spec } = splitKey(key);
    if (!focusSpecs.has(spec)) continue;
    for (const path of [...activity.wipIn, ...activity.tickedIn]) touched.get(path)?.add(spec);
  }
  const trees = new Map<string, string>();
  for (const [tree, specs] of touched) {
    const [spec] = specs;
    if (spec && specs.size === 1) trees.set(tree, spec);
  }
  return trees;
}
