import { isDeepStrictEqual } from "node:util";
import type { BoardInputs } from "../../board/inputs";
import { parkedPhases } from "../../board/parked";
import { normalizePhaseHint } from "../../context/request";
import type { PhaseEdges } from "../../core/phase-edges";
import type { Result } from "../../core/result";
import { rowKey } from "../../core/row-key";
import { awaitsMergeBack, type ClosedWork } from "../../crew/closed-work";
import type { CrewDeps } from "../../crew/deps";
import { describeHold, type Hold } from "../../crew/holds";
import { unlandedReason, type UnlandedPhase } from "../../crew/landed-work";
import type { AwaitedWork } from "../../crew/pick";
import type { Uninspected } from "../../crew/plan-inspection";
import { newChangesRequest, reviewMarker, type SentFor } from "../../crew/review-launches";
import { inScope, type CrewScope, type CrewTerms } from "../../crew/scope";
import { inFlightOverlaps, type Overlap } from "../../graph/overlap";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { HOLD_LABEL } from "../../pr/checks/rollup";
import { EditInProgress } from "../../workspaces/edit-marker";
import type { CrewLaunchRequest } from "./launch-session";
import { selectionWorld } from "./tick-ports";
import { coordinationAdvice, selectWork } from "./tick-selection";

// Whether one phase may start now. Asked when somebody names it, and again once its folder is there.

export type SelectionWorld = ReturnType<typeof selectionWorld>;
export interface Selection { coordination?: readonly Overlap[]; branch: string; tree?: string; review?: string; mergeBack?: true; edges: PhaseEdges }
export interface Work { spec: string; phase: string }

export interface AskingCrew {
  run: CrewTerms;
  scope(world: SelectionWorld): CrewScope;
  // Phases whose plan changed since the overseer read it.
  unread(world: SelectionWorld): readonly Uninspected[];
  stoodDown: ClosedWork["stoodDown"];
  sentFor: SentFor;
  // Whether these notes pass on what was answered to this question.
  passesOnAnswer(work: Work, question: string, notes: readonly string[]): boolean;
}

// Everybody else at work, without the start that is being checked.
export interface AtWork {
  holds: readonly Hold[];
  // Each claim with what is known of its session, ended ones too.
  claims: readonly Hold[];
  unlanded: readonly UnlandedPhase[];
  awaited: readonly AwaitedWork[];
  closed: ClosedWork;
}

export type Checked = Selection | EditInProgress | string;

interface StartOf {
  root: string;
  deps: CrewDeps;
  request: CrewLaunchRequest;
}

const heldOf = ({ spec, phase }: Work) => (reason: string) => spec + " " + phase + " held · " + reason;

// Answers with the checked selection, a board edit to wait for, or the reason nothing is launched. A later answer has to
// name the same branch, dependencies and shared files as the first.
export function startCheck({ root, deps, request }: StartOf) {
  const work = { spec: request.spec, phase: normalizePhaseHint(request.target) };
  const held = heldOf(work);
  let prior: Selection | undefined;
  return (read: Result<BoardInputs>, crew: AskingCrew, placed?: string): string | { world: SelectionWorld; decide(others: AtWork): Checked } => {
    if (!read.ok) return held("cannot read the board: " + read.reason);
    const { fetch } = read.value.base;
    if (fetch === "local" || !fetch.ok) return held("the published board could not be fetched");
    const found = evidence(read.value, work, crew, { root, deps, request });
    if (typeof found === "string") return held(found);
    const { world } = found;
    if (request.picked && (!isDeepStrictEqual(request.picked.edges, found.selection.edges) || request.picked.handoff !== world.handoffs.get(rowKey(work))))
      return held("its dependencies or handoff changed since it was picked. Tried again on the next tick");
    const scope = crew.scope(world);
    if (!inScope(work.spec, scope)) return held(crew.run.spec ? "this crew works on " + crew.run.spec + " only" : "its spec has a crew of its own");
    return { world, decide(others) {
      const checked = checkOne({ work, crew, scope, found, others, placed, start: { root, deps, request } });
      if (typeof checked === "string" || checked instanceof EditInProgress) return checked;
      if (prior && !isDeepStrictEqual(prior, checked)) return held("its branch, dependencies or shared files changed while it was being prepared. Try again");
      prior = structuredClone(checked);
      return checked;
    } };
  };
}

interface Evidence { world: SelectionWorld; exceptional: boolean; finished: boolean; lane: boolean; selection: Selection }

function evidence(board: BoardInputs, work: Work, crew: AskingCrew, { root, deps, request }: StartOf): Evidence | string {
  const state = board.states.get(work.spec);
  const phase = state?.phases.find(p => p.id === work.phase);
  if (!state || !phase) return "it is not on the published board";
  if (!phase.code) return "it is a task phase, which no worker runs";
  if (phase.deployed) return "it is already deployed";
  const world = selectionWorld(board, deps.now());
  const group = phase.edges.pr ?? DEFAULT_PR_GROUP;
  const layout = world.layouts.get(work.spec)?.groups.get(group);
  if (!layout) return "PR group " + group + " has no branch";
  if (!world.sessions.ok) return "cannot read the sessions on this computer: " + world.sessions.reason;
  const park = parkedPhases(board).get(rowKey(work));
  if (park && !crew.passesOnAnswer(work, park.park.question, request.notes))
    return 'waits for an answer to "' + park.park.question + '". Next: launch with the saved answer as --note';
  const stopped = crew.stoodDown(work);
  const tree = stopped?.cwd;
  if (stopped && !tree) return "nobody knows in which folder its stood-down work is";
  // A lane has no PR of its own. A review of the shared one goes to that PR's worker.
  const lane = layout.base.kind === "spec-branch";
  const review = !lane && phase.done && layout.phases.every(p => p.done) && layout.phases.at(-1)?.id === phase.id
    ? reviewFor(root, deps, board, layout.branch, crew.sentFor, work) : undefined;
  if (review) world.states = new Map(world.states).set(work.spec, { ...state,
    phases: state.phases.map(p => p === phase ? { ...p, done: false } : p) });
  const handoff = world.handoffs.get(rowKey(work));
  if (tree && handoff && tree !== handoff) return "it was stood down in " + tree + " but handed off in " + handoff;
  return { world, exceptional: !!(park || stopped || review), finished: phase.done && !review, lane,
    selection: { branch: layout.branch, tree: tree ?? handoff, review, edges: phase.edges } };
}

function reviewFor(root: string, deps: CrewDeps, board: BoardInputs, branch: string, sentFor: SentFor, work: Work) {
  if (board.prs === "local" || !board.prs.ok) return;
  const open = board.prs.value.filter(pr => pr.state === "OPEN" && pr.branch === branch);
  const pr = open[0];
  if (open.length !== 1 || !pr?.headRefOid || pr.review !== "changes-requested" || !pr.labels?.includes(HOLD_LABEL)) return;
  const review = newChangesRequest(root, deps.runner, { number: pr.number, head: pr.headRefOid }, sentFor);
  return review === undefined ? undefined : reviewMarker(review, pr.number, work.spec + " " + work.phase);
}

// A shared-file clash the overseer has not inspected, with the work that causes it.
function clashLine({ other, shared }: Overlap, holds: readonly Hold[]) {
  const hold = holds.find(({ target }) => target.spec === other);
  return "shares " + shared.length + (shared.length === 1 ? " file" : " files") + " (" + shared.join(", ") + ") with "
    + (hold ? describeHold(hold) : other);
}

// A done phase starts again only to bring its commits to the shared branch.
function finishedProblem(unlanded: readonly UnlandedPhase[], work: Work, lane: boolean): string | undefined {
  if (awaitsMergeBack(unlanded, work)) return;
  const waiting = unlanded.find(other => rowKey(other) === rowKey(work));
  return "it is done, and " + (waiting ? unlandedReason(work.spec, waiting.landed) : lane ? "it ships in the spec's final PR. A review of that PR goes to its worker: crew launch babysit " + work.spec + " default hold --review <id>"
    : "its held PR has no new changes request");
}

interface Question {
  work: Work;
  crew: AskingCrew;
  scope: CrewScope;
  found: Evidence;
  others: AtWork;
  placed?: string;
  start: StartOf;
}

function checkOne({ work, crew, scope, found, others, placed, start }: Question): Checked {
  const { root, deps, request } = start;
  const { world, exceptional, finished, lane } = found;
  const { holds, claims, unlanded, awaited, closed } = others;
  const held = heldOf(work);
  const done = finished && finishedProblem(unlanded, work, lane);
  if (done) return held(done);
  const selection: Selection = { ...found.selection, ...(finished && { mergeBack: true }) };
  if (request.picked && !request.picked.mergeBack !== !finished) return held("its last task was done or reopened since it was picked. Tried again on the next tick");
  const claimed = claims.find(({ target }) => target.spec === work.spec
    && (target.kind === "execute" ? target.id === work.phase : target.id === (selection.edges.pr ?? DEFAULT_PR_GROUP)));
  if (claimed) return held("claimed by " + describeHold(claimed));
  const row = world.ready.find(candidate => rowKey(candidate) === rowKey(work));
  const noted = !request.picked && request.notes.some(note => note.trim());
  const advice = !request.picked && row?.coordination && !noted && coordinationAdvice(row);
  if (advice) return advice;
  const coordinated = request.picked ? undefined : row?.coordination;
  const clash = inFlightOverlaps(world.nodes, work.spec, new Set(holds.map(({ target }) => target.spec)))
    .find(overlap => !coordinated?.some(checked => isDeepStrictEqual(checked, overlap)));
  if (clash) return held(clashLine(clash, holds));
  // The overseer inspected these other specs. Only their map warning can
  // be cleared. Placement must still see the same specs and shared paths.
  const ready = coordinated ? world.ready.map(candidate => candidate === row ? { ...candidate, safe: true } : candidate) : world.ready;
  const { picks, edits, reasons } = selectWork({ world: { ...world, ready }, run: crew.run, unread: crew.unread(world), projectDir: root, deps, scope, paused: false,
    holds: holds.filter(({ source }) => source !== "claim"), awaited, slots: 1, target: finished ? { ...work, mergeBack: true } : work,
    exceptional: exceptional && !request.picked, placed, closed, noted });
  for (const [name, fingerprint] of edits) return new EditInProgress(name, fingerprint);
  if (!picks.some(p => rowKey(p) === rowKey(work))) return reasons[0] ?? held("the board does not offer it");
  return { ...selection, ...(coordinated && { coordination: coordinated }) };
}
