import { isDeepStrictEqual } from "node:util";
import type { BoardInputs } from "../../board/inputs";
import { parkedPhases } from "../../board/parked";
import { rowKey } from "../../board/phase-keys";
import { normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { childLines, sectionLines } from "../../core/markdown-sections";
import type { PhaseEdges } from "../../core/phase-edges";
import type { Result } from "../../core/result";
import type { CrewDeps } from "../../crew/deps";
import { reservationOf } from "../../crew/reservations-document";
import { askCodex, awaitedWork, heldWork, readRecords, readUnlanded } from "../../crew/held-work";
import { awaitsMergeBack, closedWork } from "../../crew/closed-work";
import { readClosedLaunches } from "../../crew/gather-liveness";
import { unlandedReason, type UnlandedPhase } from "../../crew/landed-work";
import { claimHold, describeHold, type Hold } from "../../crew/holds";
import type { CodexReading } from "../../crew/worker-facts";
import { stoodDownRows, stoodDownTree } from "../../crew/retirement";
import { parseRunFile } from "../../crew/run-state";
import { boardScope, inScope, openSpecRuns } from "../../crew/scope";
import { inFlightOverlaps, type Overlap } from "../../graph/overlap";
import { HOLD_LABEL } from "../../pr/checks/rollup";
import { DEFAULT_PR_GROUP } from "../../plan/docs/pr-doc";
import type { CrewLaunchRequest } from "./launch-session";
import { EditInProgress } from "../../workspaces/edit-marker";
import { coordinationAdvice, selectWork } from "./tick-selection";
import { selectionWorld } from "./tick-ports";

export type ObserveBoard = () => Promise<Result<BoardInputs>>;
type Selection = { coordination?: ReturnType<typeof inFlightOverlaps>; branch: string; tree?: string; review?: string; mergeBack?: true; edges: PhaseEdges };
type Work = { spec: string; phase: string };

function answered(text: string, work: Work, question: string, notes: readonly string[]) {
  const lines = sectionLines(text, "Questions");
  return lines.some((line, i) => {
    const q = /^- \[(\w+)\] (\S+) (\S+) · asked \S+ · "(.+?)"(?: · recommend .*)?$/.exec(line);
    if (!q || q[2] !== work.spec || q[3] !== work.phase || q[4] !== question) return false;
    const answers = childLines(lines, i).filter(l => /^\s+- answer /.test(l));
    const a = answers.length === 1 && /^\s+- answer (\S+) \((.+)\): "(.+)"$/.exec(answers[0]!);
    return !!a && notes.includes(a[2] + " answered " + q[1] + " at " + a[1] + ': "' + a[3] + '"');
  });
}

function reviewFor(root: string, deps: CrewDeps, board: BoardInputs, branch: string, text: string, work: Work) {
  if (board.prs === "local" || !board.prs.ok) return;
  const open = board.prs.value.filter(pr => pr.state === "OPEN" && pr.branch === branch);
  const pr = open[0];
  if (open.length !== 1 || !pr?.headRefOid || pr.review !== "changes-requested" || !pr.labels?.includes(HOLD_LABEL)) return;
  const result = deps.runner.run(["gh", "api", "repos/{owner}/{repo}/pulls/" + pr.number + "/reviews", "--paginate", "--slurp"], { cwd: root });
  const pages = result.code === 0 && parseJson(result.stdout);
  if (!Array.isArray(pages)) return;
  const rows = pages.flat();
  if (!rows.every(isRecord)) return;
  const latest = rows.findLast(row => row.state === "CHANGES_REQUESTED");
  if (!latest || !Number.isSafeInteger(latest.id) || latest.commit_id !== pr.headRefOid) return;
  const marker = "relaunched for review " + latest.id + " · #" + pr.number;
  if (["Review launches", "Log"].some(section => sectionLines(text, section).some(line => line.includes(marker)))) return;
  return marker + " · " + work.spec + " " + work.phase;
}

type Evidence = { world: ReturnType<typeof selectionWorld>; exceptional: boolean; finished: boolean; selection: Selection };

function evidence(board: BoardInputs, work: Work, notes: readonly string[], text: string, root: string, deps: CrewDeps): Evidence | string {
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
  if (park && !answered(text, work, park.park.question, notes))
    return 'waits for an answer to "' + park.park.question + '". Next: launch with the saved answer as --note';
  const saved = stoodDownRows(text, work);
  const tree = saved[0] && stoodDownTree(saved[0], work);
  if (saved.length && (!tree || saved.length !== 1)) return "the run file does not name one folder for its stood-down work";
  const review = phase.done && layout.phases.every(p => p.done) && layout.phases.at(-1)?.id === phase.id
    ? reviewFor(root, deps, board, layout.branch, text, work) : undefined;
  if (review) world.states = new Map(world.states).set(work.spec, { ...state,
    phases: state.phases.map(p => p === phase ? { ...p, done: false } : p) });
  const handoff = world.handoffs.get(rowKey(work));
  if (tree && handoff && tree !== handoff) return "it was stood down in " + tree + " but handed off in " + handoff;
  return { world, exceptional: !!(park || saved.length || review), finished: phase.done && !review,
    selection: { branch: layout.branch, tree: tree ?? handoff, review, edges: phase.edges } };
}

// A shared-file clash the overseer has not inspected, with the work that causes it.
function clashLine({ other, shared }: Overlap, holds: readonly Hold[]) {
  const hold = holds.find(({ target }) => target.spec === other);
  return "shares " + shared.length + (shared.length === 1 ? " file" : " files") + " (" + shared.join(", ") + ") with "
    + (hold ? describeHold(hold) : other);
}

// A done phase starts again only to bring its commits to the shared branch.
function finishedProblem(unlanded: readonly UnlandedPhase[], work: Work): string | undefined {
  if (awaitsMergeBack(unlanded, work)) return;
  const waiting = unlanded.find(other => rowKey(other) === rowKey(work));
  return "it is done, and " + (waiting ? unlandedReason(work.spec, waiting.landed) : "its held PR has no new changes request");
}

// Answers with the checked selection, a board edit to wait for, or the reason nothing is launched.
export function launchCheck(root: string, deps: CrewDeps, request: CrewLaunchRequest, observe: ObserveBoard) {
  const work = { spec: request.spec, phase: normalizePhaseHint(request.target) };
  const held = (reason: string) => work.spec + " " + work.phase + " held · " + reason;
  let prior: Selection | undefined;
  return async (text: string, repository: string, key?: string, placed?: string, bound = false): Promise<Selection | EditInProgress | string> => {
    const read = await observe();
    if (!read.ok) return held("cannot read the board: " + read.reason);
    const { fetch } = read.value.base;
    if (fetch === "local" || !fetch.ok) return held("the published board could not be fetched");
    const result = evidence(read.value, work, request.notes, text, root, deps);
    if (typeof result === "string") return held(result);
    const { world, exceptional, finished } = result;
    if (request.picked && (!isDeepStrictEqual(request.picked.edges, result.selection.edges) || request.picked.handoff !== world.handoffs.get(rowKey(work))))
      return held("its dependencies or handoff changed since it was picked. Tried again on the next tick");
    const run = parseRunFile(text);
    const runs = openSpecRuns(root, deps.runner);
    if (!runs.ok) return held("cannot read the crew runs: " + runs.reason);
    const records = readRecords(repository);
    if (typeof records === "string") return held(records);
    if (key && !records.workers.some(row => row.state === (bound ? "outcome-unknown" : "starting") && row.reservation.launchKey === key))
      return held("the reservation of this launch changed");
    const others = { ...records, workers: records.workers.filter(row => reservationOf(row).launchKey !== key) };
    const scope = run.spec ? { spec: run.spec } : boardScope(runs.value, world.layouts);
    if (!inScope(work.spec, scope)) return held(run.spec ? "this crew works on " + run.spec + " only" : "its spec has a crew of its own");

    let unlanded: UnlandedPhase[] | undefined;
    const decide = (codex: readonly CodexReading[]): Selection | EditInProgress | string => {
      unlanded ??= readUnlanded(deps, { projectDir: root, repository, records: others, world, specs: [work.spec] });
      const done = finished && finishedProblem(unlanded, work);
      if (done) return held(done);
      const selection: Selection = { ...result.selection, ...(finished && { mergeBack: true }) };
      if (request.picked && !request.picked.mergeBack !== !finished) return held("its last task was done or reopened since it was picked. Tried again on the next tick");
      const { holds, readings } = heldWork(deps, repository, others, codex, world.claims);
      const claimed = world.claims.map(claim => claimHold(claim, readings)).find(({ target }) => target.spec === work.spec
        && (target.kind === "execute" ? target.id === work.phase : target.id === (selection.edges.pr ?? DEFAULT_PR_GROUP)));
      if (claimed) return held("claimed by " + describeHold(claimed));
      const clashes = inFlightOverlaps(world.nodes, work.spec, new Set(holds.map(({ target }) => target.spec)));
      const row = world.ready.find(candidate => rowKey(candidate) === rowKey(work));
      const advice = !request.picked && row?.coordination && !request.notes.some(note => note.trim()) && coordinationAdvice(row);
      if (advice) return advice;
      const coordinated = !request.picked ? row?.coordination : undefined;
      const clash = clashes.find(found => !coordinated?.some(checked => isDeepStrictEqual(checked, found)));
      if (clash) return held(clashLine(clash, holds));
      // The overseer inspected these other specs. Only their map warning can
      // be cleared. Placement must still see the same specs and shared paths.
      const ready = coordinated ? world.ready.map(candidate => candidate === row ? { ...candidate, safe: true } : candidate) : world.ready;
      const checked = { ...selection, coordination: coordinated };
      if (prior && !isDeepStrictEqual(prior, checked)) return held("its branch, dependencies or shared files changed while it was being prepared. Try again");
      const awaited = awaitedWork(holds, others, unlanded);
      const { picks, edits, reasons } = selectWork({ world: { ...world, ready }, run, next: text, projectDir: root, deps, scope, paused: false,
        holds: holds.filter(({ source }) => source !== "claim"), awaited,
        slots: 1, target: finished ? { ...work, mergeBack: true } : work, exceptional: exceptional && !request.picked, placed,
        closed: closedWork(readClosedLaunches(repository), unlanded), noted: !request.picked && request.notes.some(note => note.trim()) });
      for (const [name, fingerprint] of edits) return new EditInProgress(name, fingerprint);
      if (!picks.some(p => rowKey(p) === rowKey(work))) return reasons[0] ?? held("the board does not offer it");
      prior = structuredClone(checked);
      return selection;
    };
    const first = decide([]);
    if (typeof first !== "string") return first;
    const codex = await askCodex(deps, repository, others);
    return codex.length ? decide(codex) : first;
  };
}
