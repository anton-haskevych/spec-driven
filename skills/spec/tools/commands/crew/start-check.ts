import { isDeepStrictEqual } from "node:util";
import type { BoardInputs } from "../../board/inputs";
import { parkedPhases } from "../../board/parked";
import { normalizePhaseHint } from "../../context/request";
import type { LaunchObjection } from "../../crew/actions/launch-cloud";
import { workspaceProblem } from "../../crew/workspace-overlap";
import { startFacts, type StartFacts } from "../../crew/start-evidence";
import type { Result } from "../../core/result";
import { rowKey } from "../../core/row-key";
import type { AtWork } from "../../crew/at-work";
import { awaitsMergeBack } from "../../crew/closed-work";
import type { CrewDeps } from "../../crew/deps";
import { describeHold, type Hold } from "../../crew/holds";
import { unlandedReason, type UnlandedPhase } from "../../crew/landed-work";
import type { Uninspected } from "../../crew/plan-inspection";
import { newChangesRequest, reviewMarker, type SentFor } from "../../crew/review-launches";
import { directCommand, inScope, type CrewScope, type CrewTerms } from "../../crew/scope";
import { inFlightOverlaps, type Overlap } from "../../graph/overlap";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { HOLD_LABEL } from "../../pr/checks/rollup";
import { assignedPlace, phasesOnBranch } from "../../pr/groups";
import { refusalText, whyNoWorker } from "../../ready/who-runs";
import type { UnsentChange } from "../../record/unsent";
import type { CrewLaunchRequest } from "./launch-request";
import { checkPreviousDelivery } from "./delivery";
import { selectionWorld } from "./tick-ports";
import { coordinationAdvice, selectWork } from "./tick-selection";

// Whether one phase may start now. Asked when somebody names it, and again once its folder is there.

export type SelectionWorld = ReturnType<typeof selectionWorld>;
export interface Selection { coordination?: readonly Overlap[]; branch: string; tree?: string; review?: string; mergeBack?: true; facts: StartFacts }
export interface Work { spec: string; phase: string }

export interface AskingCrew {
  run: CrewTerms;
  scope(world: SelectionWorld): CrewScope;
  // Phases whose plan changed since the overseer read it.
  unread(world: SelectionWorld): readonly Uninspected[];
  // Where a worker left it that a person stopped or moved to the cloud. Nothing goes on there by itself.
  leftBy(work: Work): { cwd?: string; declined?: true } | undefined;
  sentFor: SentFor;
  // Whether these notes pass on what was answered to this question.
  passesOnAnswer(work: Work, question: string, notes: readonly string[]): boolean;
}

export type Checked = Selection | string;

interface StartOf {
  root: string;
  deps: CrewDeps;
  request: CrewLaunchRequest;
}

const heldOf = ({ spec, phase }: Work) => (reason: string) => spec + " " + phase + " held · " + reason;

// Answers with the checked selection or the reason nothing is launched. A later answer has to
// name the same branch and dependencies as the first. `unsent`: what can hold it. After the first look that is nothing.
export function startCheck({ root, deps, request }: StartOf) {
  const work = { spec: request.spec, phase: normalizePhaseHint(request.target) };
  const held = heldOf(work);
  const unverified = (reason: string) => ({ kind: "workspace", reason: held(reason) } as const);
  let prior: Selection | undefined;
  return (read: Result<BoardInputs>, crew: AskingCrew, unsent: readonly UnsentChange[] | undefined, placed?: string): LaunchObjection | { world: SelectionWorld; decide(others: AtWork): Checked } => {
    if (!read.ok) return unverified("cannot read the board: " + read.reason);
    const { fetch } = read.value.base;
    if (fetch === "local" || !fetch.ok) return unverified("the published board could not be fetched");
    const found = evidence(read.value, work, crew, { root, deps, request });
    if (typeof found === "string") return held(found);
    const { world } = found;
    const issue = workspaceProblem(world, work, placed ?? found.selection.tree);
    if (issue) return unverified(issue);
    if (request.picked && (!isDeepStrictEqual(request.picked.facts, found.selection.facts) || request.picked.handoff !== world.handoffs.get(rowKey(work))))
      return held("its dependencies or handoff changed since it was picked. Tried again on the next tick");
    const scope = crew.scope(world);
    if (!inScope(work.spec, scope)) return held(crew.run.spec ? "this crew works on " + crew.run.spec + " only" : "its spec has a crew of its own");
    return { world, decide(others) {
      const checked = checkOne({ work, crew, scope, found, others, placed, unsent, start: { root, deps, request } });
      if (typeof checked === "string") return checked;
      if (prior && !isDeepStrictEqual(prior, checked)) return held("its branch or dependencies changed while it was being prepared. Try again");
      prior = structuredClone(checked);
      return checked;
    } };
  };
}

// `group`: whose PR ships it. Setup and checks have none.
interface Evidence { world: SelectionWorld; exceptional: boolean; finished: boolean; lane: boolean; group?: string | undefined; selection: Selection }

function evidence(board: BoardInputs, work: Work, crew: AskingCrew, { root, deps, request }: StartOf): Evidence | string {
  const state = board.states.get(work.spec);
  const phase = state?.phases.find(p => p.id === work.phase);
  if (!state || !phase) return "it is not on the published board";
  const refusal = whyNoWorker(work.spec, phase, { place: request.cloud || request.picked?.toCloud ? "cloud" : "here", by: "named", direct: directCommand(crew.run.spec) });
  if (refusal) return refusalText(refusal);
  if (phase.deployed) return "it is already deployed";
  const world = checkPreviousDelivery(selectionWorld(board, deps.now()), crew.run, root, deps.runner);
  if (world.gap?.phases.has(work.phase)) return "the next shared branch is unverified";
  const facts = startFacts(world, work);
  if (!facts) return "cannot verify the selected phase";
  const layout = world.layouts.get(work.spec);
  const place = layout && assignedPlace(layout, phase.id);
  if (!layout || !place) return "PR group " + (phase.edges.pr ?? DEFAULT_PR_GROUP) + " has no branch";
  const group = layout.ownPlaces.has(phase.id) ? undefined : phase.edges.pr ?? DEFAULT_PR_GROUP;
  if (!world.sessions.ok) return "cannot read the sessions on this computer: " + world.sessions.reason;
  const park = parkedPhases(board).get(rowKey(work));
  if (park && !crew.passesOnAnswer(work, park.park.question, request.notes))
    return 'waits for an answer to "' + park.park.question + '". Next: launch with the saved answer as --note';
  const stopped = crew.leftBy(work);
  const tree = stopped?.cwd;
  if (stopped && !tree && !stopped.declined) return "nobody knows in which folder its stood-down work is";
  // A lane has no PR of its own. A review of the shared one goes to that PR's worker.
  const lane = place.base.kind === "spec-branch";
  const shipsAs = lane || group === undefined ? [] : phasesOnBranch(layout, place.branch);
  const review = phase.done && shipsAs.every(p => p.done) && shipsAs.at(-1)?.id === phase.id
    ? reviewFor(root, deps, board, place.branch, crew.sentFor, work) : undefined;
  if (review) world.states = new Map(world.states).set(work.spec, { ...state,
    phases: state.phases.map(p => p === phase ? { ...p, done: false } : p) });
  const handoff = world.handoffs.get(rowKey(work));
  if (tree && handoff && tree !== handoff) return "it was stood down in " + tree + " but handed off in " + handoff;
  return { world, exceptional: !!(park || stopped || review), finished: phase.done && !review, lane, group,
    selection: { branch: place.branch, tree: tree ?? handoff, review, facts } };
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
function finishedProblem(unlanded: readonly UnlandedPhase[], work: Work, { lane, group }: Evidence): string | undefined {
  if (awaitsMergeBack(unlanded, work)) return;
  const waiting = unlanded.find(other => rowKey(other) === rowKey(work));
  return "it is done, and " + (waiting ? unlandedReason(work.spec, waiting.landed) : group === undefined ? "nothing of it is left to send. To look again: add a phase" : lane ? "it ships in the spec's final PR. A review of that PR goes to its worker: crew launch babysit " + work.spec + " default hold --review <id>"
    : "its held PR has no new changes request");
}

interface Question {
  work: Work;
  crew: AskingCrew;
  scope: CrewScope;
  found: Evidence;
  others: AtWork;
  placed?: string;
  unsent: readonly UnsentChange[] | undefined;
  start: StartOf;
}

function checkOne({ work, crew, scope, found, others, placed, unsent, start }: Question): Checked {
  const { root, deps, request } = start;
  const { world, exceptional, finished, group } = found;
  const { holds, claims, unlanded, awaited, closed } = others;
  const held = heldOf(work);
  const done = finished && finishedProblem(unlanded, work, found);
  if (done) return held(done);
  const selection: Selection = { ...found.selection, ...(finished && { mergeBack: true }) };
  if (request.picked && !request.picked.mergeBack !== !finished) return held("its last task was done or reopened since it was picked. Tried again on the next tick");
  const claimed = claims.find(({ target }) => target.spec === work.spec
    && (target.kind === "execute" ? target.id === work.phase : target.id === group));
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
  const { picks, reasons } = selectWork({ world: { ...world, ready }, run: crew.run, unread: crew.unread(world), projectDir: root, deps, scope, paused: false,
    holds: holds.filter(({ source }) => source !== "claim"), awaited, slots: 1, target: finished ? { ...work, mergeBack: true } : work,
    exceptional: exceptional && (!request.picked || request.picked.toCloud === true), placed, unsent, closed, noted });
  if (!picks.some(p => rowKey(p) === rowKey(work))) return reasons[0] ?? held("the board does not offer it");
  return { ...selection, ...(coordinated && { coordination: coordinated }) };
}
