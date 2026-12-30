import { prerequisiteRefs } from "../../core/phase-edges";
import { rowKey } from "../../core/row-key";
import { workspaceProblem } from "../../crew/workspace-overlap";
import { startApproval } from "../../crew/start-approval";
import { loadSettings } from "../../playbook/settings";
import { uncommitted } from "../../workspaces/changes";
import { TRIES } from "../../crew/attempts";
import type { ClosedWork } from "../../crew/closed-work";
import { foreignEdits } from "../../crew/left-work";
import type { Worker } from "../../crew/rules/crews";
import { sharedLaneProblem } from "../../crew/shared-lane";
import { askedPhases } from "../../crew/asked-phases";
import { phasesHeldByQuestions } from "../../crew/rules/held-by-questions";
import { aboutOf } from "../../questions/question-doc";
import { parseRef } from "../../core/phase-ref";
import { unpublishedPlan, phasePublicationProblem } from "../../crew/worker-progress";
import { gitAt } from "../../core/git";
import { readySet } from "../../ready/ready-set";
import { whyNoWorker } from "../../ready/who-runs";
import type { Uninspected } from "../../crew/plan-inspection";
import { releaseFollowUps, releaseLoopLines } from "../../crew/release-check";
import { eligiblePicks, firstPicks, placedPicks, workKey, type AwaitedWork, type PassedOver, type Pick as Work } from "../../crew/pick";
import { executePicks, type Hold } from "../../crew/holds";
import { describePassedOver, whyNotOffered } from "./not-offered";
import { mayStart } from "../../crew/rules/release-hold";
import { startOf } from "../../plan/release-request";
import { boardSpecOffered, directCommand, inScope, isRunOpen, type CrewScope, type CrewTerms } from "../../crew/scope";
import type { CrewDeps } from "../../crew/deps";
import type { Placing } from "../../crew/rules/cloud-places";
import type { UnsentChange } from "../../record/unsent";
import type { TickWorld } from "./tick-world";

const NO_RUNNER = "crew tick: can't tell who runs this crew; run crew start again. Launching nothing";

export function coordinationAdvice(row: import("../../board/model").ReadyRow) {
  if (row.next !== "execute" || !row.phase || !row.coordination?.length) return;
  const conflicts = row.coordination.map(o => o.other + " on " + o.shared.join(", ")).join(" · ");
  return row.spec + " " + row.phase + " overlaps " + conflicts +
    ". Inspect the edits. If compatible, use crew launch execute " + row.spec + " " + row.phase + " with --note for coordination.";
}

type SelectionReads = Pick<CrewDeps, "runner" | "hosts" | "claudeHome" | "now">;

interface Selection {
  world: TickWorld;
  run: CrewTerms;
  // Phases whose plan changed since the overseer read it.
  unread: readonly Uninspected[];
  projectDir: string;
  deps: SelectionReads;
  paused: boolean;
  scope: CrewScope;
  holds: readonly Hold[];
  awaited: readonly AwaitedWork[];
  slots: number;
  // Only for a crew that keeps some at work in the cloud. It says who goes where, and `slots` counts for nothing then.
  places?: Placing;
  target?: Work;
  exceptional?: boolean;
  placed?: string;
  observedPlans?: TickWorld["plans"];
  // The unsent changes that can hold a phase. Absent: whatever waits when it is asked.
  unsent?: readonly UnsentChange[];
  closed: ClosedWork;
  // A targeted launch that says what to change. It goes past two failed tries and past another phase's edits.
  noted?: boolean;
  lastWords?(worker: Worker): string | undefined;
}

export function selectWork({ world, run, unread, projectDir, deps, scope, paused, holds, awaited, slots, places, observedPlans, unsent, target, exceptional, placed, closed, noted, lastWords }: Selection) {
  const reasons: string[] = [];
  const loops = "spec" in scope ? releaseLoopLines(world, scope.spec, holds) : [];
  const wanted = (w: Work) => !target || (w.spec === target.spec && w.phase === target.phase);
  const merging = new Map([...closed.mergeBacks, ...target?.mergeBack ? [target] : []].map(work => [rowKey(work), work]));
  const offered = new Map(closed.again.map(work => [rowKey(work), work]));
  for (const [key, work] of merging) offered.set(key, work);
  const retries = exceptional && target ? [target] : [...offered.values()].filter(w => wanted(w) && inScope(w.spec, scope));
  const eligible = eligibleWorld(world, run, closed, retries, exceptional);
  const isTaken = (work: Work) => offered.has(rowKey(work)) || !eligible.available(work, true) || holds.some(({ target: { kind, spec, id } }) => kind === "execute" && spec === work.spec && id === work.phase)
    || world.claims.some(({ claim }) => claim.spec === work.spec && claim.phase === work.phase);
  const followUps = target ? [] : [...world.states.keys()].filter(spec => inScope(spec, scope) && eligible.isOpen(spec))
    .flatMap(spec => releaseFollowUps(world, spec, { isTaken: phase => isTaken({ spec, phase }), direct: directCommand(run.spec) }));
  const unfinished = (work: Work) => merging.has(rowKey(work)) || !world.states.get(work.spec)?.phases.find(p => p.id === work.phase)?.done;
  const { runner } = run;
  const published = publishedWork(world, projectDir, deps, reasons, unsent, observedPlans);
  const why = (work: Work, reason: string) => reasons.push(work.spec + " " + work.phase + " held · " + reason);
  const release = (work: Work) => {
    const plan = (world.plans?.published ?? world.plans)?.joined(work.spec);
    const answer = plan ? mayStart(plan.spec.release, { ...startOf(plan, work.phase), claim: "new" }) : "yes";
    if (answer === "yes") return true;
    why(work, answer.reason);
    return false;
  };
  const available = (work: Work) => {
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
    const own = (path: string, head?: string) => !!last && (closed.lastIn(path) === last || (!!head && last.closing?.endHead === head));
    const issue = closed.problem ?? workspaceProblem(world, work, folder) ?? handoffProblem(world, work, deps, own, placed)
      ?? (folder && !noted ? foreignEdits(work, folder, closed, unfinished, deps.runner) : undefined)
      ?? (row && sharedLaneProblem(row, world, deps.runner, projectDir, placed, own));
    if (issue) reasons.push(work.spec + " " + work.phase + " held · " + issue);
    return !issue;
  };
  const passedOver = (work: Work, dropped: PassedOver) => { why(work, describePassedOver(work, dropped, holds, world, run.spec)); };
  if (target) eligible.ready = eligible.ready.filter(r => r.phase === target.phase && r.spec === target.spec);
  const relaunches = retries.filter(relaunch => eligible.available(relaunch)
    && (!world.nodes || canContinue(world, relaunch) || eligible.ready.some(row => row.spec === relaunch.spec
      && row.phase === relaunch.phase && row.next === "execute" && !row.treeBusy && !row.readyIn && !row.onlyOn)));
  const held = paused || !isRunOpen(run) ? "pausing" : runner === undefined ? "no runner" : undefined;
  if (held === "no runner") reasons.push(NO_RUNNER);
  if (held && !(paused && run.state === "running")) reasons.push(...relaunches.map(r => `Relaunch held (${held}): ${r.spec} ${r.phase}`));
  const active = executePicks(holds);
  const busy = new Set(active.map(work => workKey(work, world.states, world.layouts, world.gap)));
  const joined = () => new Set([...new Set(eligible.ready.map(row => row.spec))].filter(spec => world.plans?.joined(spec)));
  const board = "overseen" in scope && { active, joined: joined(), handoffs: world.handoffs };
  const offers = held || runner === undefined ? undefined : { ...eligible, busy, awaited, ...(board && { board }),
    continuations: relaunches, accept: available, ...(target && { passedOver, isNamed: true }), unanswered: run.unanswered, slots, me: runner };
  const queue = offers && (places ? placedPicks(offers, places) : eligiblePicks(offers));
  const selection = queue ? firstPicks(queue, places ? places.hasRoom : slots) : [];
  if (target && !selection.length && !reasons.length) why(target, loops.find(({ phases }) => phases.has(target.phase))?.line ?? whyNotOffered(world, run, target));
  if (!held && !target && (places ? places.hasRoom() : slots > selection.length)) {
    for (const row of world.ready) {
      if (!inScope(row.spec, scope) || !row.phase || !row.coordination) continue;
      const work = { spec: row.spec, phase: row.phase };
      if (busy.has(workKey(work, world.states, world.layouts, world.gap)) || !eligible.available(work, true) || !release(work)) continue;
      const advice = coordinationAdvice(row);
      if (advice) reasons.push(advice);
    }
  }
  const picks = selection.map(p => relaunches.includes(p) || world.handoffs?.has(rowKey(p)) ? { ...p, relaunch: true as const } : p);
  return { picks, questions: eligible.questions, reasons, notices: [...loops.map(({ line }) => line), ...followUps], fallback: queue };
}

function noProgress({ spec, phase }: Work, words?: string): string {
  const said = words?.trim().replace(/\s+/g, " ");
  return "No progress: " + spec + " execute " + phase + " · " + TRIES + " tries ended with no new commit or task. Not trying again."
    + (said ? ' Last words: "' + said + '".' : "") + " Next: crew launch execute " + spec + " " + phase + ' --note "<what to change>"';
}

function handoffProblem(world: TickWorld, work: Work, deps: SelectionReads, own: (path: string) => boolean, placed?: string) {
  const path = world.handoffs?.get(rowKey(work));
  if (!path) return;
  const plan = (world.plans?.published ?? world.plans)?.joined(work.spec);
  const next = plan?.phases.find(p => p.id === work.phase)?.tasks.find(t => !t.done);
  if (!plan || !next) return "published handoff changed";
  if (placed && path !== placed) return "handoff checkout changed";
  const edits = uncommitted(gitAt(path, deps.runner));
  if (!edits.ok) return "handoff checkout is unreadable: " + edits.reason;
  if (edits.value.paths.length && !own(path)) return "handoff checkout has edits";
}

function publishedWork(world: TickWorld, root: string, deps: SelectionReads, reasons: string[], unsent?: readonly UnsentChange[], source?: TickWorld["plans"]) {
  const plans = world.plans;
  const git = gitAt(root, deps.runner);
  const checked = new Map<string, string | undefined>();
  const problem = (spec: string) => {
    if (!plans) return;
    if (!checked.has(spec)) checked.set(spec, unpublishedPlan(source ?? plans, git, root, spec, unsent));
    return checked.get(spec);
  };
  return ({ spec, phase }: Work) => {
    if (!plans) return true;
    const target = world.states.get(spec)?.phases.find(p => p.id === phase);
    const edges = target?.edges;
    const dependencies = (edges ? prerequisiteRefs(edges) : [])
      .map(ref => parseRef(ref).target).filter(name => world.states.has(name));
    const reason = problem(spec) ?? phasePublicationProblem(plans, spec, phase)
      ?? dependencies.map(problem).find(Boolean)
      ?? (target && startApproval(source ? plans.joined(spec) : (plans.published ?? plans).joined(spec), target,
        kind => loadSettings(root, deps.runner).crew.selfApprove.includes(kind)));
    const line = spec + " " + phase + " held · " + reason;
    if (reason && !reasons.includes(line)) reasons.push(line);
    return !reason;
  };
}

function eligibleWorld(world: TickWorld, run: CrewTerms, closed: ClosedWork, retries: readonly Work[], exceptional?: boolean) {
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
  const parked = phasesHeldByQuestions(askedPhases(run, world.questions), states);
  const available = (work: Work, advise = false) => {
    const { spec } = work;
    if (world.gap?.spec === spec && world.gap.phases.has(work.phase)) return false;
    if (!open(spec) || parked.has(rowKey(work))) return false;
    if (!exceptional && (closed.stoodDown(work) || (closed.movesToCloud(work) && !(work as Work).mergeBack))) return false;
    if (world.handoffs?.has(rowKey(work))) return (run.spec === spec || retries.some(own => rowKey(own) === rowKey(work))) && (advise || canContinue(world, work));
    return true;
  };
  const ready = world.ready.filter(r => r.safe && r.stale === undefined && r.phase && available({ spec: r.spec, phase: r.phase }));
  return { ...world, available, isOpen: open, ready, questions };
}

function canContinue(world: TickWorld, work: Work) {
  const state = world.states.get(work.spec);
  if (!state || !world.nodes || world.claims.some(h => h.claim.spec === work.spec && h.claim.phase === work.phase)) return false;
  if (world.ready.some(row => row.spec === work.spec && row.next === "review")) return false;
  return (work.mergeBack || readySet(state, world.nodes).ready.some(p => p.id === work.phase && !whyNoWorker(work.spec, p, { place: "here", by: "named" })))
    && !world.ready.some(r => r.spec === work.spec && r.phase === work.phase && (!r.safe || r.stale || r.treeBusy || r.readyIn || r.onlyOn));
}
