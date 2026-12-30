import { isOverdue, isoDay } from "../core/schedule";
import type { PhaseState, SpecState } from "../core/spec-state";
import { blockers, neighborhood } from "../graph/neighborhood";
import { isFinished, type SpecNode } from "../graph/nodes";
import { worksApart } from "../core/work-kind";
import { phaseWork } from "../plan/phase-stage";
import { stagesOf } from "../plan/work-left";
import { displayLanes, remainingFollowUps } from "./no-code";
import { readySet } from "../ready/ready-set";
import { phaseActivity, type PhaseActivity } from "./activity";
import { boardCards } from "./card-rows";
import { needsYou } from "./attention";
import { flightRows, isOnBoard, readyInWorkspaces } from "./flight";
import { focusLane, focusOrder, withFocusPositions } from "./focus";
import { joinFlightRows } from "./joins";
import { parkedPhases } from "./parked";
import { ownerField } from "./people";
import { isBaseGoodToShow, type BaseRef, type BoardInputs, type WorkspaceView } from "./inputs";
import { observedFlights, type BoardView } from "./observed";
import { BOARD_VERSION, type Board, type BlockedRow, type NextStep, type ReadyRow } from "./model";
import { rowKey } from "../core/row-key";
import { markSafe, rankReady, unblockCounts } from "./rank";
import { applyPreferences } from "../plan/revision/priority";
import { treeTarget, workspaceTarget, type TreeTarget } from "./tree-target";

const FETCH_LOCK_FAILURE = /cannot lock ref/;

interface Placement {
  inputs: BoardView;
  today: string;
  unblocks: ReadonlyMap<string, number>;
  activity: ReadonlyMap<string, PhaseActivity>;
  inFlight: ReadonlySet<string>;
  handoffs?: ReadonlySet<string>;
  // Phases parked on a question: neither ready nor blocked until it's answered.
  parked: ReadonlySet<string>;
}

// A spec that exists only on a branch: its rows run in that worktree.
interface BranchOrigin {
  workspace: string;
  branch: string;
}

interface SpecLanes {
  ready: ReadyRow[];
  blocked: BlockedRow[];
}

function rankedLanes(inputs: BoardView, now: Date, handoffs?: ReadonlySet<string>, spec?: string) {
  const today = isoDay(now);
  const open = [...inputs.nodes.values()].filter((node) => !isFinished(node));
  const active = open.filter((node) => node.status !== "paused");
  const activity = phaseActivity(inputs.states, inputs.workspaces, inputs.joinedActivity);
  const inFlight = "snapshot" in inputs ? observedFlights(inputs, activity) : joinFlightRows(flightRows(activity, inputs), inputs);
  const parked = parkedPhases(inputs);
  const placement: Placement = { inputs, today, handoffs, unblocks: unblockCounts(inputs.states, inputs.nodes), activity, inFlight: new Set(inFlight.map(rowKey)), parked: new Set(parked.keys()) };
  const lanes = active.filter(node => !spec || node.spec.name === spec).map(node => specLanes(node, placement));
  if (!spec) lanes.push(...branchOnlyLanes(inputs.workspaces, placement));
  if (!handoffs) for (const { node, state, allowed } of remainingFollowUps(inputs)) {
    lanes.push(phaseLanes(node, state, placement, undefined, allowed));
  }
  const order = focusOrder(inputs, today);
  const candidates = markSafe(lanes.flatMap(spec => spec.ready), inFlight, withBranchOnlyNodes(inputs), inputs.states,
    handoffs && inputs.joinedActivity);
  const ranked = rankReady(withFocusPositions(candidates, order));
  const ready = applyPreferences(ranked, inputs.states);
  const blocked = lanes.flatMap((spec) => spec.blocked);
  return { open, active, inFlight, parked, order, ready, blocked };
}

export function crewCandidates(inputs: BoardInputs, now: Date, handoffs: ReadonlySet<string>, spec?: string) {
  return rankedLanes(inputs, now, handoffs, spec).ready;
}

export function buildBoard(inputs: BoardView, now: Date, me?: string): Board {
  const { open, active, inFlight, parked, order, ready: ranked, blocked } = rankedLanes(inputs, now);
  const { ready, noCode } = displayLanes(ranked, inputs);
  blocked.push(...releaseWaits(active, inputs));
  const focus = focusLane({ inFlight, ready, blocked }, order, inputs, me);
  const { duplicates, ...counts } = inputs.counts;
  return {
    version: BOARD_VERSION,
    repo: inputs.repo,
    generatedAt: now.toISOString(),
    here: inputs.currentPath,
    ...(me ? { me } : {}),
    ...mainCheckout(inputs.workspaces),
    ...boardCards(inputs, isoDay(now)),
    base: baseHeader(inputs.base),
    lanes: { focus: focus.rows, inFlight, ready, noCode, blocked, needsYou: needsYou(active, inputs, now, inFlight, parked.values()) },
    footer: {
      ...counts,
      paused: open.length - active.length,
      backlog: inputs.backlogCount,
      duplicates,
      ...unavailable(inputs),
      ...(inputs.oldestCheck !== undefined && now.getTime() - inputs.oldestCheck >= 60_000 && { foldersCheckedAt: new Date(inputs.oldestCheck).toISOString() }),
      ...(focus.otherSessions.length > 0 ? { otherSessions: focus.otherSessions } : {}),
    },
  };
}

function releaseWaits(active: SpecNode[], inputs: BoardView): BlockedRow[] {
  return active.flatMap(node => {
    const spec = node.spec.name;
    const stages = stagesOf(spec, inputs.plans, inputs.prDocs.get(spec));
    return [...stages].flatMap(([phase, stage]) => stage === "merged"
      ? [{ spec, phase, ...ownerField(node.meta), reasons: ["merged · awaiting release"] }] : []);
  });
}

function unavailable(inputs: BoardView): Pick<Board["footer"], "prs" | "prsNote" | "sessions" | "observation"> {
  const { prs, prsNote } = inputs;
  const health = "snapshot" in inputs ? inputs.health :
    inputs.sessions !== "local" && !inputs.sessions.ok ? { sessions: inputs.sessions.reason } : {};
  return { ...(prs !== "local" && !prs.ok ? { prs: prs.reason } : {}), ...(prsNote !== undefined && { prsNote }), ...health };
}

function complete(inputs: BoardView): boolean {
  return !("snapshot" in inputs) || (!inputs.health.sessions && !inputs.health.observation && isBaseGoodToShow(inputs.base));
}

function specLanes(node: SpecNode, placement: Placement): SpecLanes {
  const stage = placement.inputs.stages.get(node.spec.name);
  if (stage) return stageLanes(node, stage, placement);
  const state = placement.inputs.states.get(node.spec.name);
  if (!state) return { ready: [], blocked: [] };
  return openSpecLanes(node, state, placement);
}

// A stale spec, like an unreviewed one, offers its review in place of its phases.
function openSpecLanes(node: SpecNode, state: SpecState, placement: Placement, origin?: BranchOrigin): SpecLanes {
  const review = node.meta.stale !== undefined || awaitsReview(state, placement);
  return review ? stageLanes(node, "review", placement, origin) : phaseLanes(node, state, placement, origin);
}

// A written spec's next session is its review, until a review lands anywhere or a phase starts.
function awaitsReview(state: SpecState, { inputs, inFlight }: Placement): boolean {
  const name = state.spec.name;
  const copies = [state, ...inputs.workspaces.flatMap((workspace) => workspace.states.get(name) ?? [])];
  const started = state.phases.some((phase) => inFlight.has(rowKey({ spec: name, phase: phase.id })));
  return state.phases.length > 0 && !started && copies.every((copy) => copy.reviewed === false && !copy.phases.some((phase) => phase.done));
}

function phaseLanes(node: SpecNode, state: SpecState, placement: Placement, origin?: BranchOrigin, allowed?: Set<PhaseState>): SpecLanes {
  const name = node.spec.name;
  const landed = (phase: PhaseState) => {
    if (allowed && !allowed.has(phase)) return false;
    const key = rowKey({ spec: name, phase: phase.id });
    return (!placement.inFlight.has(key) || placement.handoffs?.has(key)) && !placement.parked.has(key);
  };
  const { ready, waiting } = readySet(state, placement.inputs.nodes);
  const readyIn = readyInWorkspaces(state, placement.activity, placement.inputs.nodes);
  const lanes: SpecLanes = { ready: ready.filter(landed).map((phase) => phaseRow(node, state, phase, placement, origin)), blocked: [] };
  for (const { phase, reasons } of waiting.filter(({ phase }) => landed(phase))) {
    const inWorkspace = readyIn.get(phase.id);
    if (inWorkspace) lanes.ready.push(readyInRow(phaseRow(node, state, phase, placement), inWorkspace, placement.inputs, phase));
    else lanes.blocked.push({ spec: name, phase: phase.id, ...(origin ? { target: { workspace: origin.workspace } } : {}), ...ownerField(node.meta), reasons });
  }
  return lanes;
}

// Ready only where its needs are ticked: that worktree is the target, busy or not. Setup and checks never work there.
function readyInRow(row: ReadyRow, readyIn: NonNullable<ReadyRow["readyIn"]>, inputs: BoardView, phase: PhaseState): ReadyRow {
  if (worksApart(phase)) return { ...row, readyIn, safe: false };
  const { treeBusy: _groupTree, ...rest } = row, { target, busy } = workspaceTarget(readyIn.workspace, inputs);
  return { ...rest, target, readyIn, safe: false, ...(busy ? { treeBusy: busy } : {}) };
}

// The first worktree holding a branch-only spec stands in for its base (as in phaseActivity).
function branchOnlyLanes(workspaces: readonly WorkspaceView[], placement: Placement): SpecLanes[] {
  const seen = new Set<string>();
  return workspaces.flatMap((workspace) =>
    [...workspace.branchOnly].flatMap(([name, node]) => {
      const state = workspace.states.get(name);
      if (seen.has(name) || placement.inputs.nodes.has(name) || !state || !isOnBoard(node)) return [];
      seen.add(name);
      const origin = { workspace: workspace.path, branch: workspace.branch ?? workspace.path };
      return [openSpecLanes(node, state, placement, origin)];
    }),
  );
}

function stageLanes(node: SpecNode, step: Exclude<NextStep, "execute">, { inputs, today, unblocks }: Placement, origin?: BranchOrigin): SpecLanes {
  const name = node.spec.name;
  const target = origin ? { workspace: origin.workspace } : { newWorktree: name };
  const reasons = blockers(neighborhood(inputs.nodes, name)).map((link) => `needs ${link.other}${link.phases ? `#${link.phases}` : ""}`);
  if (reasons.length > 0) return { ready: [], blocked: [{ spec: name, ...(origin ? { target } : {}), ...ownerField(node.meta), reasons }] };
  const { priority, due, updated, stale } = node.meta;
  const row: ReadyRow = {
    spec: name,
    next: step,
    title: node.title ?? name,
    target,
    ...(origin ? { onlyOn: origin.branch } : {}),
    ...ownerField(node.meta),
    priority,
    due,
    overdue: isOverdue(due, today),
    updated,
    unblocks: unblocks.get(rowKey({ spec: name })) ?? 0,
    safe: origin === undefined && complete(inputs),
    ...(stale ? { stale } : {}),
  };
  return { ready: [row], blocked: [] };
}

function phaseRow(node: SpecNode, state: SpecState, phase: PhaseState, { inputs, activity, today, unblocks }: Placement, origin?: BranchOrigin): ReadyRow {
  const name = node.spec.name;
  const due = phase.schedule.due ?? node.meta.due;
  const tree: TreeTarget = origin ? { target: { workspace: origin.workspace } } : treeTarget(state, phase.id, inputs, activity);
  return {
    spec: name,
    phase: phase.id,
    target: tree.target,
    ...(tree.busy ? { treeBusy: tree.busy } : {}),
    ...(origin ? { onlyOn: origin.branch } : {}),
    ...ownerField(node.meta),
    next: "execute",
    work: phaseWork(phase) ?? "no code",
    title: phase.name,
    prGroup: phase.edges.pr,
    priority: phase.schedule.priority ?? node.meta.priority,
    due,
    overdue: isOverdue(due, today),
    updated: node.meta.updated,
    unblocks: unblocks.get(rowKey({ spec: name, phase: phase.id })) ?? 0,
    safe: origin === undefined && tree.busy === undefined && complete(inputs),
  };
}

// Overlap only: a branch-only spec in flight still edits the files its code map names.
function withBranchOnlyNodes(inputs: BoardView): Map<string, SpecNode> {
  const nodes = new Map(inputs.nodes);
  for (const workspace of inputs.workspaces) for (const [name, node] of workspace.branchOnly) if (!nodes.has(name)) nodes.set(name, node);
  return nodes;
}

function mainCheckout(workspaces: readonly WorkspaceView[]): Pick<Board, "mainCheckout"> {
  const main = workspaces.find((workspace) => workspace.isMain);
  return main ? { mainCheckout: main.path } : {};
}

function baseHeader(base: BaseRef): Board["base"] {
  const { fetch, isCurrent, ...read } = base;
  if (fetch === "local") return { ...read, mode: "local" };
  if (fetch.ok || isCurrent) return { ...read, mode: "fetched" };
  return { ...read, mode: FETCH_LOCK_FAILURE.test(fetch.reason) ? "busy" : "offline", reason: fetch.reason };
}
