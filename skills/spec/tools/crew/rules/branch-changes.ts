import type { Attribution, BranchPush, LanePusher } from "../../plan/docs/branch-push";

// One commit the default branch lacks. A merge lists only what its author changed beyond the automatic result.
export interface BranchCommit {
  id: string;
  parents: string[];
  paths: string[];
}

// Paths a commit changed and this merge left as they are on the default branch, or away when it has none.
export interface DroppedChange {
  merge: string;
  paths: string[];
}

export interface LaneHistory {
  lane: string;
  phases: { id: string; done: boolean }[];
  // The lane's own line of commits: its first parents back to the default branch.
  line: ReadonlySet<string>;
}

export interface BranchHistory {
  head: string;
  cutFrom: string;
  commits: readonly BranchCommit[];
  // Paths that would differ on the default branch after a merge.
  differs: ReadonlySet<string>;
  pushes: readonly BranchPush[];
  attributed: readonly Attribution[];
  ticks: readonly { phase: string; commit: string }[];
  lanes: readonly LaneHistory[];
}

type ChangeOwner = { phase: string } | "sitter" | { unclear: string; lane?: string };

export interface BranchChange {
  commit: string;
  paths: string[];
  owner: ChangeOwner;
}

interface PushedRange {
  commits: ReadonlySet<string>;
  // The pusher's own line. What came in through another parent needs its own proof.
  line: ReadonlySet<string>;
  by?: BranchPush["by"];
}

// Whose each change is that a merge would bring in. A commit whose every path is already the same on the default
// branch changes nothing there, so it is left out.
export function branchChanges(history: BranchHistory): BranchChange[] {
  const graph = new Map(history.commits.map((commit) => [commit.id, commit]));
  const ranges = pushedRanges(history, graph);
  return history.commits.flatMap((commit) => {
    const paths = commit.paths.filter((path) => history.differs.has(path));
    if (paths.length === 0) return [];
    return ownersOf(commit.id, history, graph, ranges).map((owner) => ({ commit: commit.id, paths, owner }));
  });
}

// Read back from the tip: an entry whose push never landed is never reached. Nobody accounts for a gap, so it has no `by`.
function pushedRanges({ head, cutFrom, pushes }: BranchHistory, graph: Graph): PushedRange[] {
  const ranges: PushedRange[] = [];
  let tip: string | undefined = head;
  while (tip !== undefined && graph.has(tip)) {
    const held = reachable(graph, tip);
    const push = widestInto(tip, pushes.filter(({ from }) => from !== tip && (from === cutFrom || held.has(from))), graph);
    const from: string | undefined = push?.from ?? lastKnownTip(tip, held, pushes, graph);
    const before = from === undefined ? new Set<string>() : reachable(graph, from);
    ranges.push({
      commits: new Set([...held].filter((id) => !before.has(id))),
      line: new Set(firstParents(graph, tip).filter((id) => !before.has(id))),
      ...(push && { by: push.by }),
    });
    tip = from;
  }
  return ranges;
}

function widestInto(tip: string, pushes: readonly BranchPush[], graph: Graph): BranchPush | undefined {
  return pushes.filter(({ to }) => to === tip).toSorted((a, b) => reachable(graph, a.from).size - reachable(graph, b.from).size)[0];
}

function lastKnownTip(tip: string, held: ReadonlySet<string>, pushes: readonly BranchPush[], graph: Graph): string | undefined {
  const known = pushes.map(({ to }) => to).filter((to) => to !== tip && held.has(to));
  return known.toSorted((a, b) => reachable(graph, b).size - reachable(graph, a).size)[0];
}

function ownersOf(commit: string, history: BranchHistory, graph: Graph, ranges: readonly PushedRange[]): ChangeOwner[] {
  // A recorded task commit is exact. Everything else is judged by who pushed it.
  const ticked = [...new Set(history.ticks.filter((tick) => tick.commit === commit).map(({ phase }) => phase))];
  if (ticked.length > 0) return ticked.map((phase) => ({ phase }));
  const settled = history.attributed.findLast((each) => each.commit === commit);
  if (settled) return [settled.by];
  const range = ranges.find(({ commits }) => commits.has(commit));
  if (!range?.by || !range.line.has(commit)) return [laneOwner(commit, history)];
  if (range.by === "sitter") return ["sitter"];
  return [pushedBy(commit, range.by, history, graph)];
}

function pushedBy(commit: string, by: LanePusher, history: BranchHistory, graph: Graph): ChangeOwner {
  const lane = history.lanes.find((each) => each.lane === by.lane);
  const phase = lane?.phases.find(({ id }) => id === by.phase);
  if (!lane || !phase) return laneOwner(commit, history, lane);
  // An unfinished phase blocks the release, so naming it is safe whoever wrote the commit.
  if (!phase.done) return { phase: phase.id };
  if (by.beside && !laneDone(lane)) return { unclear: `it could belong to phase ${by.beside.join(" or ")}, which was in progress in the same lane`, lane: lane.lane };
  const finishedLater = history.ticks.some((tick) => tick.phase === phase.id && reachable(graph, tick.commit).has(commit));
  if (by.unfinished && !finishedLater) return { unclear: `phase ${phase.id} was unfinished when it was pushed, and no task was closed on it since`, lane: lane.lane };
  return { phase: phase.id };
}

// Without a phase to name, a lane answers for its commits once all of it is done. A lane cut later shares the older
// one's line, so a commit on several lines needs all of them done.
function laneOwner(commit: string, { lanes }: BranchHistory, named?: LaneHistory): ChangeOwner {
  const holders = named ? [named] : lanes.filter(({ line }) => line.has(commit));
  const open = holders.find((lane) => !laneDone(lane)) ?? holders[0];
  const last = open?.phases.at(-1);
  if (!open || !last) return { unclear: "nobody recorded who brought it in" };
  if (laneDone(open) || (named && open.phases.length === 1)) return { phase: last.id };
  return { unclear: "nobody recorded which phase of its lane it belongs to", lane: open.lane };
}

function laneDone(lane: LaneHistory): boolean {
  return lane.phases.every(({ done }) => done);
}

type Graph = ReadonlyMap<string, BranchCommit>;

function reachable(graph: Graph, from: string): Set<string> {
  const seen = new Set<string>();
  const next = [from];
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    const commit = graph.get(id);
    if (!commit || seen.has(id)) continue;
    seen.add(id);
    next.push(...commit.parents);
  }
  return seen;
}

function firstParents(graph: Graph, from: string): string[] {
  const line: string[] = [];
  for (let commit = graph.get(from); commit; commit = graph.get(commit.parents[0] ?? "")) line.push(commit.id);
  return line;
}
