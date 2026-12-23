import { prerequisiteRefs } from "../../core/phase-edges";
import { rowKey } from "../../board/phase-keys";
import { approvalOf } from "../../questions/gate";
import { unsavedEdits } from "../../trees/uncommitted";
import { TRIES } from "../../crew/attempts";
import type { ClosedWork } from "../../crew/closed-work";
import { foreignEdits } from "../../crew/left-work";
import type { LaunchReleased } from "../../crew/launch-released";
import { EditInProgress } from "../../workspaces/edit-marker";
import { sharedLaneProblem } from "../../crew/shared-lane";
import { crewLeaseProblem } from "../../workspaces/coordination";
import { launchScope } from "../../crew/pickup-scope";
import { parkedPhases } from "../../crew/managed-tick-picks";
import { targetKey } from "../../crew/reservations-document";
import { aboutOf } from "../../questions/question-doc";
import { parseRef } from "../../graph/relations";
import { unpublishedPlan, phasePublicationProblem } from "../../crew/worker-progress";
import { gitAt, gitCommonDir } from "../../core/git";
import { readySet } from "../../ready/ready-set";
import { inspectionLine, uninspected } from "../../crew/plan-inspection";
import { releaseFollowUps, releaseLoopLines } from "../../crew/release-check";
import { eligiblePicks, firstPicks, workKey, type AwaitedWork, type PassedOver, type Pick } from "../../crew/pick";
import { executePicks, type Hold } from "../../crew/holds";
import { describePassedOver, whyNotOffered } from "./not-offered";
import { mayStart } from "../../crew/rules/release-hold";
import { startOf } from "../../plan/release-request";
import { continuations, stoodDownRows } from "../../crew/retirement";
import { boardSpecOffered, inScope, isRunOpen, type CrewScope } from "../../crew/scope";
import type { CrewDeps } from "../../crew/deps";
import { type RunFile } from "../../crew/run-state";
import type { TickWorld } from "./tick";

const NO_RUNNER = "crew tick: can't tell who runs this crew; run crew start again. Launching nothing";

export function coordinationAdvice(row: import("../../board/model").ReadyRow) {
  if (row.next !== "execute" || !row.phase || !row.coordination?.length) return;
  const conflicts = row.coordination.map(o => o.other + " on " + o.shared.join(", ")).join(" · ");
  return row.spec + " " + row.phase + " overlaps " + conflicts +
    ". Inspect the edits. If compatible, use crew launch execute " + row.spec + " " + row.phase + " with --note for coordination.";
}

interface Selection {
  world: TickWorld;
  run: RunFile;
  next: string;
  projectDir: string;
  deps: CrewDeps;
  paused: boolean;
  scope: CrewScope;
  edits?: Map<string, string>;
  holds: readonly Hold[];
  awaited: readonly AwaitedWork[];
  slots: number;
  target?: Pick;
  exceptional?: boolean;
  placed?: string;
  source?: TickWorld["plans"];
  closed: ClosedWork;
  // A targeted launch that says what to change. It goes past two failed tries and past another phase's edits.
  noted?: boolean;
  lastWords?(launch: LaunchReleased): string | undefined;
}

export function selectWork({ world, run, next, projectDir, deps, scope, paused, holds, awaited, slots, source, target, exceptional, placed, closed, noted, lastWords, edits = new Map<string, string>() }: Selection) {
  const reasons: string[] = [];
  const loops = "spec" in scope ? releaseLoopLines(world, scope.spec, holds) : [];
  const followUps = "spec" in scope ? releaseFollowUps(world, scope.spec, run.runner) : [];
  const unread = "spec" in scope ? uninspected(next, world, scope.spec) : [];
  const wanted = (w: Pick) => !target || (w.spec === target.spec && w.phase === target.phase);
  const merging = new Map([...closed.mergeBacks, ...target?.mergeBack ? [target] : []].map(work => [rowKey(work), work]));
  const offered = new Map(continuations(next).map(work => [rowKey(work), work]));
  for (const [key, work] of merging) offered.set(key, work);
  const retries = exceptional && target ? [target] : [...offered.values()].filter(w => wanted(w) && inScope(w.spec, scope));
  const eligible = eligibleWorld(world, run, next, retries, exceptional);
  const unfinished = (work: Pick) => merging.has(rowKey(work)) || !world.states.get(work.spec)?.phases.find(p => p.id === work.phase)?.done;
  const { runner } = run;
  const published = publishedWork(world, projectDir, deps, reasons, source);
  const why = (work: Pick, reason: string) => reasons.push(work.spec + " " + work.phase + " held · " + reason);
  const release = (work: Pick) => {
    const plan = (world.plans?.published ?? world.plans)?.joined(work.spec);
    const answer = plan ? mayStart(plan.spec.release, { ...startOf(plan, work.phase), claim: "new" }) : "yes";
    if (answer === "yes") return true;
    why(work, answer.reason);
    return false;
  };
  const available = (work: Pick) => {
    if (!release(work)) return false;
    const changes = merging.has(rowKey(work)) ? undefined : unread.find(({ phase }) => phase === work.phase);
    if (changes) {
      if (target) why(work, "its plan was not read since it changed: " + changes.changed.join("; ") + ". Next: a normal crew tick shows how to accept it");
      return false;
    }
    if (!published(work)) return false;
    const row = world.ready.find(r => r.safe && r.spec === work.spec && r.phase === work.phase);
    const last = closed.last(work);
    if (!noted && closed.stopped(work)) {
      reasons.push(noProgress(work, last && lastWords?.(last)));
      return false;
    }
    const folder = placed ?? world.handoffs?.get(rowKey(work)) ?? (row?.target && "workspace" in row.target ? row.target.workspace : last?.cwd);
    const own = (path: string, head?: string) => !!last && (closed.lastIn(path) === last || (!!head && last.endHead === head));
    const issue = closed.problem ?? handoffProblem(world, work, deps, own, placed)
      ?? (folder && !noted ? foreignEdits(work, folder, closed, unfinished, deps.runner) : undefined)
      ?? (deps.machine?.automatic ? workspaceProblem(projectDir, deps, work) : undefined)
      ?? (row && sharedLaneProblem(row, world, deps.runner, projectDir, placed, own));
    if (issue instanceof EditInProgress) edits.set(issue.name, issue.fingerprint);
    else if (issue) reasons.push(work.spec + " " + work.phase + " held · " + issue);
    return !issue;
  };
  const passedOver = (work: Pick, dropped: PassedOver) => { why(work, describePassedOver(dropped, holds, world)); };
  if (target) eligible.ready = eligible.ready.filter(r => r.phase === target.phase && r.spec === target.spec);
  const relaunches = retries.filter(relaunch => eligible.available(relaunch)
    && (!world.nodes || canContinue(world, relaunch) || eligible.ready.some(row => row.spec === relaunch.spec
      && row.phase === relaunch.phase && row.next === "execute" && !row.treeBusy && !row.readyIn && !row.onlyOn)));
  const held = paused || !isRunOpen(run) ? "pausing" : runner === undefined ? "no runner" : undefined;
  if (held === "no runner") reasons.push(NO_RUNNER);
  if (held && !(paused && run.state === "running")) reasons.push(...relaunches.map(r => `Relaunch held (${held}): ${r.spec} ${r.phase}`));
  const busy = new Set(executePicks(holds).map(work => workKey(work, world.states, world.layouts)));
  const queue = held || runner === undefined ? undefined : eligiblePicks({ ...eligible, busy, awaited,
    continuations: relaunches, accept: available, ...(target && { passedOver }), unanswered: run.unanswered, slots, me: runner });
  const selection = queue ? firstPicks(queue, slots) : [];
  if (target && !selection.length && !reasons.length && !edits.size) why(target, loops.find(({ phases }) => phases.has(target.phase))?.line ?? whyNotOffered(world, run, target));
  if (!held && !target && slots > selection.length) {
    for (const row of world.ready) {
      if (!inScope(row.spec, scope) || !row.phase || !row.coordination) continue;
      const work = { spec: row.spec, phase: row.phase };
      if (busy.has(workKey(work, world.states, world.layouts)) || !eligible.available(work, true) || !release(work)) continue;
      const advice = coordinationAdvice(row);
      if (advice) reasons.push(advice);
    }
  }
  const picks = selection.map(p => relaunches.includes(p) || world.handoffs?.has(rowKey(p)) ? { ...p, relaunch: true as const } : p);
  const inspection = "spec" in scope ? inspectionLine(next, world, scope.spec, holds) : undefined;
  return { picks, questions: eligible.questions, reasons, unread, notices: [...loops.map(({ line }) => line), ...(inspection ? [inspection] : []), ...followUps], edits, fallback: deps.machine?.automatic ? queue : undefined };
}

function noProgress({ spec, phase }: Pick, words?: string): string {
  const said = words?.trim().replace(/\s+/g, " ");
  return "No progress: " + spec + " execute " + phase + " · " + TRIES + " tries ended with no new commit or task. Not trying again."
    + (said ? ' Last words: "' + said + '".' : "") + " Next: crew launch execute " + spec + " " + phase + ' --note "<what to change>"';
}

function handoffProblem(world: TickWorld, work: Pick, deps: CrewDeps, own: (path: string) => boolean, placed?: string) {
  const path = world.handoffs?.get(rowKey(work));
  if (!path) return;
  const plan = (world.plans?.published ?? world.plans)?.joined(work.spec);
  const next = plan?.phases.find(p => p.id === work.phase)?.tasks.find(t => !t.done);
  if (!plan || !next) return "published handoff changed";
  if (next.gate && !approvalOf(plan, work.phase, next.id)) return "approval required for " + next.id;
  if (placed && path !== placed) return "handoff checkout changed";
  const edits = unsavedEdits(path, deps.runner);
  if (!edits.ok) return "handoff checkout is unreadable: " + edits.reason;
  if (edits.value.paths.length && !own(path)) return "handoff checkout has edits";
}

function publishedWork(world: TickWorld, root: string, deps: CrewDeps, reasons: string[], source = world.plans) {
  const plans = world.plans;
  const git = gitAt(root, deps.runner);
  const checked = new Map<string, string | undefined>();
  const problem = (spec: string) => {
    if (!plans) return;
    if (!checked.has(spec)) checked.set(spec, unpublishedPlan(source ?? plans, git, root, spec));
    return checked.get(spec);
  };
  return ({ spec, phase }: Pick) => {
    if (!plans) return true;
    const edges = world.states.get(spec)?.phases.find(p => p.id === phase)?.edges;
    const dependencies = (edges ? prerequisiteRefs(edges) : [])
      .map(ref => parseRef(ref).target).filter(name => world.states.has(name));
    const reason = problem(spec) ?? phasePublicationProblem(plans, spec, phase)
      ?? dependencies.map(problem).find(Boolean);
    const line = spec + " " + phase + " held · " + reason;
    if (reason && !reasons.includes(line)) reasons.push(line);
    return !reason;
  };
}

function eligibleWorld(world: TickWorld, run: RunFile, text: string, retries: readonly Pick[], exceptional?: boolean) {
  const { states, nodes } = world;
  const open = (spec: string) => {
    if (!nodes) return true;
    const node = nodes.get(spec);
    return node && run.runner && boardSpecOffered(node, run.runner);
  };
  const pending = (world.questions ?? []).filter(row => !row.answer && row.version && open(row.spec));
  const questions = pending.filter(row => {
    const target = aboutOf(row.about);
    if (!target) return row.about.startsWith("card:");
    if (target.spec !== row.spec) return false;
    const phases = states.get(row.spec)?.phases;
    if (phases && !phases.some(p => p.id === target.phase && !p.done && !p.deployed)) return false;
    const tasks = world.phaseTasks?.(row.spec, target.phase);
    return !target.task || !tasks || tasks.some(t => t.id === target.task && !t.done);
  });
  const parked = parkedPhases({ states, run, questions: world.questions ?? [] });
  const available = (work: Pick, advise = false) => {
    const { spec, phase } = work;
    if (!open(spec) || parked.has(targetKey({ kind: "execute", spec, id: phase }))) return false;
    if (!exceptional && stoodDownRows(text, work).length) return false;
    if (world.handoffs?.has(rowKey(work))) return (run.spec === spec || retries.some(own => rowKey(own) === rowKey(work))) && (advise || canContinue(world, work));
    return true;
  };
  const ready = world.ready.filter(r => r.safe && r.stale === undefined && r.phase && available({ spec: r.spec, phase: r.phase }));
  return { ...world, available, ready, questions };
}

function canContinue(world: TickWorld, work: Pick) {
  const state = world.states.get(work.spec);
  if (!state || !world.nodes || world.claims.some(h => h.claim.spec === work.spec && h.claim.phase === work.phase)) return false;
  return (work.mergeBack || readySet(state, world.nodes).ready.some(p => p.id === work.phase && p.code))
    && !world.ready.some(r => r.spec === work.spec && r.phase === work.phase && (!r.safe || r.stale || r.treeBusy || r.readyIn || r.onlyOn));
}

function workspaceProblem(projectDir: string, deps: CrewDeps, work: Pick) {
  const common = gitCommonDir(gitAt(projectDir, deps.runner));
  if (!common.ok) return common.reason;
  return crewLeaseProblem(common.value, launchScope(common.value, { kind: "execute", spec: work.spec, id: work.phase }));
}
