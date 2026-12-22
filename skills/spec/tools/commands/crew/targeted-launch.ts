import { isDeepStrictEqual } from "node:util";
import type { BoardInputs } from "../../board/inputs";
import { parkedPhases } from "../../board/parked";
import { rowKey } from "../../board/phase-keys";
import { prClaimId } from "../../claims/pr-claim";
import { normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { childLines, sectionLines } from "../../core/markdown-sections";
import type { PhaseEdges } from "../../core/phase-edges";
import type { Result } from "../../core/result";
import type { CrewDeps } from "../../crew/deps";
import { participant } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { parseRunFile } from "../../crew/run-state";
import { boardScope, inScope, openSpecRuns } from "../../crew/scope";
import { inFlightOverlaps } from "../../graph/overlap";
import { HOLD_LABEL } from "../../pr/actions/hold";
import { DEFAULT_PR_GROUP } from "../../plan/docs/pr-doc";
import type { CrewLaunchRequest } from "./launch-session";
import { EditInProgress } from "../../workspaces/edit-marker";
import { coordinationAdvice, executions, selectWork } from "./tick-selection";
import { selectionWorld } from "./tick-ports";

export type ObserveBoard = () => Promise<Result<BoardInputs>>;
type Selection = { coordination?: ReturnType<typeof inFlightOverlaps>; branch: string; tree?: string; review?: string; edges: PhaseEdges };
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

function evidence(board: BoardInputs, work: Work, notes: readonly string[], text: string, root: string, deps: CrewDeps) {
  const state = board.states.get(work.spec);
  const phase = state?.phases.find(p => p.id === work.phase);
  if (!state || !phase?.code || phase.deployed) return;
  const world = selectionWorld(board, deps.now());
  const group = phase.edges.pr ?? DEFAULT_PR_GROUP;
  const layout = world.layouts.get(work.spec)?.groups.get(group);
  if (!layout || !world.sessions.ok || board.claims.some(({ claim }) =>
    claim.spec === work.spec && (claim.phase === work.phase || claim.phase === prClaimId(group)))) return;
  const park = parkedPhases(board).get(rowKey(work));
  if (park && !answered(text, work, park.park.question, notes)) return;
  const prefix = "- " + work.spec + " " + work.phase + " · tree ";
  const saved = sectionLines(text, "Stood down").filter(line => line.startsWith(prefix));
  const tree = saved[0]?.slice(prefix.length).split(" · ")[0];
  if (saved.length && (!tree || saved.length !== 1)) return;
  const review = phase.done && layout.phases.every(p => p.done) && layout.phases.at(-1)?.id === phase.id
    ? reviewFor(root, deps, board, layout.branch, text, work) : undefined;
  if (phase.done && !review) return;
  if (review) world.states = new Map(world.states).set(work.spec, { ...state,
    phases: state.phases.map(p => p === phase ? { ...p, done: false } : p) });
  const handoff = world.handoffs.get(rowKey(work));
  if (tree && handoff && tree !== handoff) return;
  return { world, exceptional: !!(park || saved.length || review),
    selection: { branch: layout.branch, tree: tree ?? handoff, review, edges: phase.edges } };
}

export function launchCheck(root: string, deps: CrewDeps, request: CrewLaunchRequest, observe: ObserveBoard) {
  const work = { spec: request.spec, phase: normalizePhaseHint(request.target) };
  let prior: Selection | undefined;
  return async (text: string, repository: string, key?: string, placed?: string, bound = false) => {
    const read = await observe();
    if (!read.ok || read.value.base.fetch === "local" || !read.value.base.fetch.ok) return;
    const result = evidence(read.value, work, request.notes, text, root, deps);
    if (!result) return;
    const { world, selection, exceptional } = result;
    if (request.picked && !isDeepStrictEqual(request.picked.edges, selection.edges)) return;
    const run = parseRunFile(text);
    if (request.picked && request.picked.handoff !== world.handoffs.get(rowKey(work))) return;
    const runs = openSpecRuns(root, deps.runner);
    const records = participant(repository, false);
    if (!runs.ok || !records || (key && !records.workers.some(row =>
      row.state === (bound ? "outcome-unknown" : "starting") && row.reservation.launchKey === key))) return;
    const scope = run.spec ? { spec: run.spec } : boardScope(runs.value, world.layouts);
    if (!inScope(work.spec, scope)) return;
    const out = executions(records.launches);
    for (const row of records.workers) {
      const { launchKey, target } = reservationOf(row);
      if (launchKey !== key && target.kind === "execute") out.push({ spec: target.spec, phase: target.id });
    }
    const busy = new Set([...out.map(p => p.spec), ...world.claims.map(h => h.claim.spec)]);
    const clashes = inFlightOverlaps(world.nodes, work.spec, busy);
    const row = world.ready.find(candidate => rowKey(candidate) === rowKey(work));
    if (!request.picked && row?.coordination && !request.notes.some(note => note.trim())) return coordinationAdvice(row);
    const coordinated = !request.picked ? row?.coordination : undefined;
    if (clashes.some(clash => !coordinated?.some(checked => isDeepStrictEqual(checked, clash)))) return;
    if (coordinated) {
      // The overseer inspected these other specs. Only their map warning can
      // be cleared. Placement must still see the same specs and shared paths.
      world.ready = world.ready.map(candidate => candidate === row ? { ...candidate, safe: true } : candidate);
    }
    const checked = { ...selection, coordination: coordinated };
    if (prior && !isDeepStrictEqual(prior, checked)) return;
    const resultSet = selectWork({ world, run, next: text, projectDir: root, deps, scope, paused: false, busy: out, awaitingMerge: out, slots: 1,
      target: work, exceptional: exceptional && !request.picked, placed });
    for (const [name, fingerprint] of resultSet.edits) return new EditInProgress(name, fingerprint);
    if (!resultSet.picks.some(p => rowKey(p) === rowKey(work))) return resultSet.reasons[0];
    prior = structuredClone(checked);
    return selection;
  };
}
