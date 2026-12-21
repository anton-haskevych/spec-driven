import { selectWork, executions } from "./tick-selection";
import { recoverLaunches } from "../../crew/launch-recovery";
import { rememberTick, withPendingEdits } from "../../crew/wait-project";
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
