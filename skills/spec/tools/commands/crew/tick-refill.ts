import { recoverLaunches } from "../../crew/launch-recovery";
import { rememberTick, withPendingEdits } from "../../crew/wait-project";
import { withControl } from "./controller";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { sectionLines } from "../../core/markdown-sections";
import { rowKey } from "../../board/phase-keys";
import { approvalOf } from "../../questions/gate";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { EditInProgress } from "../../workspaces/edit-marker";
import { sharedLaneProblem } from "../../crew/lane-close-out";
import { workerTitle } from "../../crew/ordinary-capacity";
import { crewLeaseProblem } from "../../workspaces/coordination";
import { launchScope } from "../../crew/pickup-scope";
import { parkedPhases } from "../../crew/managed-tick-picks";
import { targetKey } from "../../crew/reservations-document";
import { aboutOf } from "../../questions/question-doc";
import { parseRef } from "../../graph/relations";
import { unpublishedPlan, phasePublicationProblem } from "../../crew/worker-progress";
import { gitAt, gitCommonDir } from "../../core/git";
import { readySet } from "../../ready/ready-set";
import { eligiblePicks, firstPicks, workKey, type Pick } from "../../crew/pick";
import { parseLaunchTitle } from "../../launch/title";
import { questionLine } from "../../questions/list";
import { continuations } from "../../crew/retirement";
import type { pendingLaunches } from "../../crew/ordinary-picks";
import { boardSpecOffered, inScope, isRunOpen, type CrewScope } from "../../crew/scope";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { controllerToken, parseRunFile, type RunFile, type LaunchedEntry } from "../../crew/run-state";
import type { Agent } from "../../sessions/agents";
import { MACHINE_WORKERS } from "../../crew/machine";
import type { CrewLaunchResult } from "./launch-session";
import type { TickWorld, TickPorts, Report } from "./tick";

const NO_RUNNER = "crew tick: can't tell who runs this crew; run crew start again. Launching nothing";

interface Refill {
  store: RunFileStore;
  edits: Map<string, string>;
  pending: NonNullable<ReturnType<typeof pendingLaunches>>;
  remaining: readonly LaunchedEntry[];
  agents: readonly Agent[];
  world: TickWorld;
  ports: TickPorts;
  report: Report;
  run: RunFile;
  next: string;
  projectDir: string;
  deps: CrewDeps;
  closed: number;
  paused: boolean;
  scope: CrewScope;
}

export async function refill({ store, edits, pending, remaining, agents, ports, report, world, run, next, projectDir, deps, closed, paused, scope }: Refill) {
  // Pausing (or a run that stood down or finished) closes sessions out but never starts new ones; neither
  // does a run that doesn't say whose it is, since every pick and launch is offered to the runner.
  const { released, confirmed, receipt } = await recoverLaunches(projectDir, deps, next);
  next = receipt ?? next;
  for (const title of [...released, ...confirmed]) {
    report.forYou = report.forYou.filter(line => line !== "Dispatch unconfirmed. Preserve slot and target for " + title);
    report.done.push((confirmed.has(title) ? "Confirmed original launch: " : "Released interrupted preparation: ") + title);
  }
  const held = pending.extra.filter(p => !released.has(workerTitle({ kind: "execute", spec: p.spec, id: p.phase })));
  const slots = Math.max(0, run.caps.workers - occupied(remaining, agents));
  const result = selectWork({ world, run, next, projectDir, deps, scope, paused,
    out: [...held, ...executions(remaining)], slots, edits });
  const { questions } = result;
  const current = parseRunFile(next);
  if (run.runner && current.state !== "finished") {
    const recovered = [...pending.recovered, ...current.launched.filter(entry => confirmed.has(entry.title))];
    try {
      const saved = rememberTick(store, deps, next, agents, world.plans, recovered, edits);
      if (saved !== next && !changeIfUnchanged(store.path, next, saved)) return "Crew run changed. Observe again.";
      next = saved;
    } catch (error) {
      edits.clear();
      report.forYou.push("Observation unavailable · " + (error instanceof Error ? error.message : "crew state"));
    }
  }
  if (store.read() !== next) return "Crew run changed. Observe again.";
  const observed = edits.size;
  return async () => {
    const launched = await fillSlots(result, ports, report, slots, world, next);
    report.forYou.push(...result.reasons);
    if (edits.size > observed && !await saveLateEdits(store, next, edits)) report.forYou.push("Crew run changed. Observe again.");
    else if (edits.size) report.done.push("Waiting for a board edit · crew wait with the current controller");
    // A worker's question is the overseer's call (oversee-crew §5); only a Gate: approval waits on the runner.
    const asked = questions.map((row) => row.kind === "gate"
      ? `Question: ${questionLine(row)} · answer: question answer ${row.spec} ${row.id} "<their words>"`
      : `Decide: ${questionLine(row)} · yours (oversee-crew §5): question answer ${row.spec} ${row.id} "<decision> (overseer: <why>)"`);
    const gates = questions.filter((row) => row.kind === "gate").length;
    const toDecide = questions.length - gates;
    const open = `${toDecide === 0 ? "" : ` · ${toDecide} to decide`}${gates === 0 ? "" : ` · ${gates} ${gates === 1 ? "approval" : "approvals"} open`}`;
    return [...report.done, ...report.forYou, ...asked, `Tick: ${closed} closed out · ${launched} launched · ${report.forYou.length} for you${open}`].join("\n");
  };
}

async function saveLateEdits(store: RunFileStore, original: string, edits: Map<string, string>) {
  const text = store.read();
  if (!text || controllerToken(text) !== controllerToken(original) || parseRunFile(text).state !== "running") return false;
  return withControl(store, text, false, () => {
    const saved = withPendingEdits(store, text, edits);
    return !!saved && changeIfUnchanged(store.path, text, saved);
  });
}

function occupied(entries: readonly LaunchedEntry[], agents: readonly Agent[]) {
  return entries.filter(entry => parseLaunchTitle(entry.title)?.sub === "execute"
    && agents.some(agent => agent.id === entry.id && agent.state === "working")).length;
}

export function executions(entries: readonly LaunchedEntry[]) {
  return entries.flatMap(entry => {
    const t = parseLaunchTitle(entry.title);
    return t?.sub === "execute" ? [{ spec: t.spec, phase: t.phase ?? "" }] : [];
  });
}

export function coordinationAdvice(row: import("../../board/model").ReadyRow) {
  if (row.next !== "execute" || !row.phase || !row.coordination?.length) return;
  const conflicts = row.coordination.map(o => o.other + " on " + o.shared.join(", ")).join(" · ");
  return row.spec + " " + row.phase + " overlaps " + conflicts +
    ". Inspect the edits. If compatible, use crew launch execute " + row.spec + " " + row.phase + " with --note for coordination.";
}

interface Selection extends Omit<Refill, "store" | "ports" | "report" | "remaining" | "pending" | "agents" | "closed" | "edits"> {
  edits?: Map<string, string>;
  out: Pick[];
  slots: number;
  target?: Pick;
  exceptional?: boolean;
  placed?: string;
  source?: TickWorld["plans"];
}

export function selectWork({ world, run, next, projectDir, deps, scope, paused, out, slots, source, target, exceptional, placed, edits = new Map<string, string>() }: Selection) {
  const reasons: string[] = [];
  const eligible = eligibleWorld(world, run, next, exceptional);
  const { runner } = run;
  const published = publishedWork(world, projectDir, deps, reasons, source);
  const available = (work: Pick) => {
    if (!published(work)) return false;
    const row = world.ready.find(r => r.safe && r.spec === work.spec && r.phase === work.phase);
    const issue = handoffProblem(world, work, deps, placed)
      ?? (deps.machine?.automatic ? workspaceProblem(projectDir, deps, work) : undefined)
      ?? (row && sharedLaneProblem(row, world, deps.runner, projectDir, placed));
    if (issue instanceof EditInProgress) edits.set(issue.name, issue.fingerprint);
    else if (issue) reasons.push(work.spec + " " + work.phase + " held · " + issue);
    return !issue;
  };
  const wanted = (w: Pick) => !target || (w.spec === target.spec && w.phase === target.phase);
  const retries = exceptional && target ? [target] : continuations(next).filter(w => wanted(w) && inScope(w.spec, scope));
  if (target) eligible.ready = eligible.ready.filter(r => r.phase === target.phase && r.spec === target.spec);
  const relaunches = retries.filter(relaunch => eligible.available(relaunch)
    && (!world.nodes || ((exceptional || run.spec !== undefined) && canContinue(world, relaunch)) || eligible.ready.some(row => row.spec === relaunch.spec
      && row.phase === relaunch.phase && row.next === "execute" && !row.treeBusy && !row.readyIn && !row.onlyOn)));
  const held = paused || !isRunOpen(run) ? "pausing" : runner === undefined ? "no runner" : undefined;
  if (held === "no runner") reasons.push(NO_RUNNER);
  if (held && !(paused && run.state === "running")) reasons.push(...relaunches.map(r => `Relaunch held (${held}): ${r.spec} ${r.phase}`));
  const busy = new Set(out.map(work => workKey(work, world.states, world.layouts)));
  const queue = held || runner === undefined ? undefined : eligiblePicks({ ...eligible, busy, launched: out,
    continuations: relaunches, accept: available, unanswered: run.unanswered, slots, me: runner });
  const selection = queue ? firstPicks(queue, slots) : [];
  if (!held && !target && slots > selection.length) {
    for (const row of world.ready) {
      if (!inScope(row.spec, scope) || !row.phase || !row.coordination) continue;
      const work = { spec: row.spec, phase: row.phase };
      if (busy.has(workKey(work, world.states, world.layouts)) || !eligible.available(work, true)) continue;
      const advice = coordinationAdvice(row);
      if (advice) reasons.push(advice);
    }
  }
  const picks = selection.map(p => relaunches.includes(p) || world.handoffs?.has(rowKey(p)) ? { ...p, relaunch: true as const } : p);
  return { picks, questions: eligible.questions, reasons, edits, fallback: deps.machine?.automatic ? queue : undefined };
}

function handoffProblem(world: TickWorld, work: Pick, deps: CrewDeps, placed?: string) {
  const path = world.handoffs?.get(rowKey(work));
  if (!path) return;
  const plan = (world.plans?.published ?? world.plans)?.joined(work.spec);
  const next = plan?.phases.find(p => p.id === work.phase)?.tasks.find(t => !t.done);
  if (!plan || !next) return "published handoff changed";
  if (next.gate && !approvalOf(plan, work.phase, next.id)) return "approval required for " + next.id;
  if (placed && path !== placed) return "handoff checkout changed";
  if (hasUncommittedChanges(path, deps.runner)) return "handoff checkout has edits or is unreadable";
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
    const dependencies = [...edges?.needs ?? [], ...edges?.needsDeployed ?? []]
      .map(ref => parseRef(ref).target).filter(name => world.states.has(name));
    const reason = problem(spec) ?? phasePublicationProblem(plans, spec, phase)
      ?? dependencies.map(problem).find(Boolean);
    const line = spec + " " + phase + " held · " + reason;
    if (reason && !reasons.includes(line)) reasons.push(line);
    return !reason;
  };
}

async function fillSlots({ picks, edits, fallback }: ReturnType<typeof selectWork>, ports: TickPorts, report: Report,
  slots: number, world: TickWorld, original: string) {
  const results: CrewLaunchResult[] = [];
  let index = 0;
  async function fill() {
    for (;;) {
      if (index === picks.length) {
        const next = fallback?.next();
        if (!next || next.done) return;
        picks.push(next.value);
      }
      const i = index++;
      const pick = picks[i]!;
      const edges = world.states.get(pick.spec)?.phases.find(p => p.id === pick.phase)?.edges;
      const result = await ports.launch({ subCommand: "execute", spec: pick.spec, target: pick.phase, hold: false,
        notes: [], picked: { edges, original, handoff: world.handoffs?.get(rowKey(pick)) } }).catch((error): CrewLaunchResult => ({ text: String(error) }));
      results[i] = result;
      if (result.full || result.launched) return;
    }
  }
  await Promise.all(Array.from({ length: Math.min(slots, picks.length, MACHINE_WORKERS) }, fill));
  let launched = 0;
  for (const [i, result] of results.entries()) {
    const pick = picks[i]!;
    if (result.edit) {
      edits.set(result.edit.name, result.edit.fingerprint);
    } else if (result.launched) {
      launched++;
      report.done.push(result.text.split("\n").at(-1) ?? result.text);
    } else {
      const lines = result.full ? report.done : report.forYou;
      lines.push(pick.spec + " " + pick.phase + " not launched: " + result.text);
    }
  }
  return launched;
}

function eligibleWorld(world: TickWorld, run: RunFile, text: string, exceptional?: boolean) {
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
  const stoodDown = sectionLines(text, "Stood down");
  const available = (work: Pick, advise = false) => {
    const { spec, phase } = work;
    if (!open(spec) || parked.has(targetKey({ kind: "execute", spec, id: phase }))) return false;
    if (!exceptional && stoodDown.some(line => line.startsWith("- " + spec + " " + phase + " · tree "))) return false;
    if (world.handoffs?.has(rowKey(work))) return run.spec === spec && (advise || canContinue(world, work));
    return true;
  };
  const ready = world.ready.filter(r => r.safe && r.stale === undefined && r.phase && available({ spec: r.spec, phase: r.phase }));
  return { ...world, available, ready, questions };
}

function canContinue(world: TickWorld, work: Pick) {
  const state = world.states.get(work.spec);
  if (!state || !world.nodes || world.claims.some(h => h.claim.spec === work.spec && h.claim.phase === work.phase)) return false;
  return readySet(state, world.nodes).ready.some(p => p.id === work.phase && p.code)
    && !world.ready.some(r => r.spec === work.spec && r.phase === work.phase && (!r.safe || r.stale || r.treeBusy || r.readyIn || r.onlyOn));
}

function workspaceProblem(projectDir: string, deps: CrewDeps, work: Pick) {
  const common = gitCommonDir(gitAt(projectDir, deps.runner));
  if (!common.ok) return common.reason;
  return crewLeaseProblem(common.value, launchScope(common.value, { kind: "execute", spec: work.spec, id: work.phase }));
}
