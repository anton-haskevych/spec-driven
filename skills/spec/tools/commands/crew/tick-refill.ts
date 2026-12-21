import { recheckOffers } from "../../crew/slot-recheck";
import { dirname } from "node:path";
import { activeGrant } from "../../crew/run-authority";
import { phaseDocDone } from "../../plan/state-source";
import { selectWork, executions } from "./tick-selection";
import { recoverLaunches } from "../../crew/launch-recovery";
import { sampleDecision, withPendingEdits } from "../../crew/wait-project";
import { withControl } from "./controller";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { rowKey } from "../../board/phase-keys";
import { workerTitle } from "../../crew/ordinary-capacity";
import { parseLaunchTitle } from "../../launch/title";
import { questionLine } from "../../questions/list";
import type { pendingLaunches } from "../../crew/ordinary-picks";
import { type CrewScope } from "../../crew/scope";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { controllerToken, parseRunFile, type RunFile, type LaunchedEntry } from "../../crew/run-state";
import type { Agent } from "../../sessions/agents";
import { MACHINE_WORKERS } from "../../crew/machine";
import type { CrewLaunchResult } from "./launch-session";
import type { TickWorld, TickPorts, Report } from "./tick";

interface Refill {
  token?: string;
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

export async function refill({ token, store, edits, pending, remaining, agents, ports, report, world, run, next, projectDir, deps, closed, paused, scope }: Refill) {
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
  const current = parseRunFile(next);
  const recovered = [...pending.recovered, ...current.launched.filter(entry => confirmed.has(entry.title))];
  const record = run.runner && current.state !== "finished" && !deps.pass
    ? sampleDecision(store, deps, next, agents, world, scope, recovered) : undefined;
  const result = selectWork({ world, run, next, projectDir, deps, scope, paused,
    out: [...held, ...executions(remaining)], slots, edits });
  if (deps.pass) {
    const saved = activeGrant(next, deps.pass.grant.binding);
    if (!saved || saved.stage !== "ready" || !deps.pass.authorized(next) || held.length || result.reasons.length
      || result.questions.length || result.picks.length !== 1 || result.fallback?.next().value || !completedFirst(world, saved.phase, run.spec))
      result.picks.length = 0;
    result.fallback = undefined;
  }
  const { questions } = result;
  if (record) {
    try {
      const saved = record(edits);
      if (saved !== next && !changeIfUnchanged(store.path, next, saved)) return "Crew run changed. Observe again.";
      next = saved;
    } catch (error) {
      edits.clear();
      report.forYou.push("Observation unavailable · " + (error instanceof Error ? error.message : "crew state"));
    }
  }
  if (store.read() !== next) return "Crew run changed. Observe again.";
  if (deps.machine?.automatic && (!result.picks.length && !paused || closed || released.size)) {
    const directory = deps.machine.directory(dirname(dirname(dirname(store.path))));
    const withdraw = !paused && !result.picks.length ? { store, text: next } : undefined;
    recheckOffers(directory, { deps, withdraw });
  }
  const observed = edits.size;
  return async () => {
    const starts = await fillSlots(result, ports, report, slots, world, next);
    const launched = starts.length;
    const [first] = [...remaining, ...starts];
    if (!paused && !deps.pass && token && run.spec && deps.afterPick && first && launched + remaining.length === 1
      && !held.length && !report.forYou.length && !edits.size && !questions.length) {
      const message = await deps.afterPick(projectDir, run.spec, token, first.id).catch(() => "Automatic starts are off.");
      report.done.push(message);
    }
    report.forYou.push(...result.reasons);
    if (edits.size > observed && !await saveLateEdits(store, next, edits)) report.forYou.push("Crew run changed. Observe again.");
    else if (edits.size) report.done.push("Waiting for a board edit · crew wait with the current controller");
    return renderRefill(report, questions, closed, launched);
  };
}

function renderRefill(report: Report, questions: ReturnType<typeof selectWork>["questions"], closed: number, launched: number) {
  // A worker's question is the overseer's call (oversee-crew §5); only a Gate: approval waits on the runner.
  const asked = questions.map((row) => row.kind === "gate"
    ? `Question: ${questionLine(row)} · answer: question answer ${row.spec} ${row.id} "<their words>"`
    : `Decide: ${questionLine(row)} · yours (oversee-crew §5): question answer ${row.spec} ${row.id} "<decision> (overseer: <why>)"`);
  const gates = questions.filter((row) => row.kind === "gate").length;
  const toDecide = questions.length - gates;
  const open = `${toDecide === 0 ? "" : ` · ${toDecide} to decide`}${gates === 0 ? "" : ` · ${gates} ${gates === 1 ? "approval" : "approvals"} open`}`;
  return [...report.done, ...report.forYou, ...asked, `Tick: ${closed} closed out · ${launched} launched · ${report.forYou.length} for you${open}`].join("\n");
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
  const launched: LaunchedEntry[] = [];
  for (const [i, result] of results.entries()) {
    const pick = picks[i]!;
    if (result.edit) {
      edits.set(result.edit.name, result.edit.fingerprint);
    } else if (result.launched) {
      launched.push(result.launched);
      report.done.push(result.text.split("\n").at(-1) ?? result.text);
    } else {
      const lines = result.full ? report.done : report.forYou;
      lines.push(pick.spec + " " + pick.phase + " not launched: " + result.text);
    }
  }
  return launched;
}

function completedFirst(world: TickWorld, id: string, spec?: string) {
  const source = world.plans?.published ?? world.plans;
  const phase = spec && source?.joined(spec)?.phases.find(p => p.id === id);
  return source?.record.kind === "read" && source.record.live && phase && !phase.retired && phaseDocDone(phase);
}
