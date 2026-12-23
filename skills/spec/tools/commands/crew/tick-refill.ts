import { recheckOffers } from "../../crew/slot-recheck";
import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { closedWork, type ClosedWork } from "../../crew/closed-work";
import { workersOf } from "../../crew/read-workers";
import { awaitedWork, heldWork } from "../../crew/held-work";
import { participant } from "../../crew/machine-participants";
import type { Worker } from "../../crew/rules/crews";
import type { UnlandedPhase } from "../../crew/landed-work";
import type { CodexReading } from "../../crew/worker-facts";
import { activeGrant } from "../../crew/run-authority";
import { phaseDocDone } from "../../plan/state-source";
import { inspectionLine, recordInspection, uninspected } from "../../crew/plan-inspection";
import { decidedIn } from "../../crew/retirement";
import { selectWork } from "./tick-selection";
import { recoverLaunches } from "../../crew/launch-recovery";
import { sampleDecision, withPendingEdits } from "../../crew/wait-project";
import { withControl } from "../../crew/controller";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { rowKey } from "../../core/row-key";
import { unavailable, type SchedulingResult } from "./tick-result";
import type { pendingLaunches } from "../../crew/ordinary-picks";
import type { CrewScope } from "../../crew/scope";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { controllerToken, inspectionIn, parseRunFile, withInspection, type RunFile, type LaunchedEntry } from "../../crew/run-state";
import { MACHINE_WORKERS } from "../../crew/machine";
import type { CrewLaunchResult } from "./launch-session";
import type { TickWorld, TickPorts, Report } from "./tick";

interface Refill {
  token?: string;
  inspected?: string;
  store: RunFileStore;
  edits: Map<string, string>;
  pending: NonNullable<ReturnType<typeof pendingLaunches>>;
  codex: readonly CodexReading[];
  remaining: readonly LaunchedEntry[];
  unlanded: readonly UnlandedPhase[];
  world: TickWorld;
  ports: TickPorts;
  report: Report;
  run: RunFile;
  next: string;
  projectDir: string;
  deps: CrewDeps;
  complete: boolean;
  closed: number;
  paused: boolean;
  scope: CrewScope;
}

export async function refill({ token, inspected, store, edits, pending, codex, remaining, unlanded, ports, report, world, run, next, projectDir, deps, complete, closed, paused, scope }: Refill) {
  // Pausing (or a run that stood down or finished) closes sessions out but never starts new ones; neither
  // does a run that doesn't say whose it is, since every pick and launch is offered to the runner.
  const { released, confirmed, receipt } = await recoverLaunches(projectDir, deps, next, world.claims, codex);
  next = receipt ?? next;
  for (const title of [...released, ...confirmed]) {
    report.forYou = report.forYou.filter(line => line !== "Dispatch unconfirmed. Preserve slot and target for " + title);
    report.done.push((confirmed.has(title) ? "Confirmed original launch: " : "Released interrupted preparation: ") + title);
  }
  const work = currentWork(store, deps, codex, remaining, world.claims);
  if (!work) return unavailable("crew tick: cannot verify outstanding assignments");
  const holds = work.holds.filter(({ target, source }) => target.kind === "execute" && source !== "claim");
  const slots = Math.max(0, run.caps.workers - holds.filter(hold => hold.run === basename(store.path)).length);
  // Only the overseer's own tick says the plan was read. A background pass holds what changed.
  if (!deps.pass && "spec" in scope && run.state !== "finished") {
    const inspection = recordInspection(inspectionIn(next), world, scope.spec, holds, inspected);
    if (inspection.problem) report.forYou.push(inspection.problem);
    const read = withInspection(next, inspection.note);
    if (read !== next && !changeIfUnchanged(store.path, next, read)) return unavailable("Crew run changed. Observe again.");
    next = read;
  }
  const current = parseRunFile(next);
  const recovered = [...pending.recovered, ...current.launched.filter(entry => confirmed.has(entry.title))];
  const record = run.runner && current.state !== "finished" && deps.pass?.grant.version !== 1
    ? sampleDecision(store, deps, next, codex, world, scope, recovered) : undefined;
  const awaited = awaitedWork(work.holds, work.records, unlanded);
  const history = { ...closedWork(workersOf(work.repository), unlanded), ...decidedIn(next) };
  const seen = inspectionIn(next);
  const toRead = "spec" in scope ? inspectionLine(seen, world, scope.spec, holds) : undefined;
  const words = await wordsOfStopped(world.ready, history, ports);
  const result = selectWork({ world, run, unread: "spec" in scope ? uninspected(seen, world, scope.spec) : [], projectDir, deps, scope, paused,
    holds, awaited, slots, edits, closed: history, lastWords: launch => words.get(launch) });
  if (deps.pass?.grant.version === 1) restrictSuccessor(result, deps.pass, next, holds.filter(hold => !remaining.some(entry => entry.id === hold.workerId)).length, world, run.spec);
  const { questions } = result;
  let observedDecision = false;
  if (record) {
    try {
      const saved = record(edits);
      if (saved !== next && !changeIfUnchanged(store.path, next, saved)) return unavailable("Crew run changed. Observe again.");
      next = saved;
      observedDecision = true;
    } catch (error) {
      edits.clear();
      report.forYou.push("Observation unavailable · " + (error instanceof Error ? error.message : "crew state"));
    }
  }
  if (store.read() !== next) return unavailable("Crew run changed. Observe again.");
  updateDemand(store, deps, next, paused, result.picks.length, closed + released.size);
  const observed = edits.size;
  return async () => {
    if (!paused && !deps.pass && token && deps.afterSelection && observedDecision) {
      const message = await deps.afterSelection(projectDir, run.spec, token, next).catch(() => "Automatic starts are off.");
      report.done.push(message);
    }
    const { starts, capacity, uncertain } = await fillSlots(result, ports, report, slots, world, next);
    const launched = starts.length;
    report.forYou.push(...result.notices, ...(toRead ? [toRead] : []), ...result.reasons);
    if (edits.size > observed && !await saveLateEdits(store, next, edits)) report.forYou.push("Crew run changed. Observe again.");
    else if (edits.size) report.done.push("Waiting for a board edit · crew wait with the current controller");
    return { kind: "scheduled", report, started: starts, reconciled: closed, questions, pending: questions,
      observation: observedDecision ? "verified" : "unavailable", capacity, uncertain, complete, prerequisite: !complete && !launched && !capacity } satisfies SchedulingResult;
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

// Read after close-out and recovery. A run without the machine's records has only its own rows.
function currentWork(store: RunFileStore, deps: CrewDeps, codex: readonly CodexReading[], remaining: readonly LaunchedEntry[], claims: TickWorld["claims"]) {
  const repository = realpathSync.native(dirname(dirname(dirname(store.path))));
  const records = deps.machine?.automatic ? participant(repository, false)
    : { workers: [], launches: remaining.map(entry => ({ ...entry, repository, run: basename(store.path) })) };
  return records && { repository, records, ...heldWork(deps, repository, records, codex, claims) };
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
        notes: [], picked: { edges, original, handoff: world.handoffs?.get(rowKey(pick)), ...(pick.mergeBack && { mergeBack: true }) } }).catch((error): CrewLaunchResult => ({ uncertain: true, text: String(error) }));
      results[i] = result;
      if (result.full || result.launched || result.uncertain) return;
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
  return { starts: launched, capacity: results.some(r => r.full),
    uncertain: results.flatMap((r, i) => r.uncertain ? [rowKey(picks[i]!)] : []) };
}

function completedFirst(world: TickWorld, id: string, spec?: string) {
  const source = world.plans?.published ?? world.plans;
  const phase = spec && source?.joined(spec)?.phases.find(p => p.id === id);
  return source?.record.kind === "read" && source.record.live && phase && !phase.retired && phaseDocDone(phase);
}

function restrictSuccessor(result: ReturnType<typeof selectWork>, pass: NonNullable<CrewDeps["pass"]>,
  next: string, held: number, world: TickWorld, spec?: string) {
  const saved = activeGrant(next, pass.grant.binding);
  if (!saved || saved.stage !== "ready" || !pass.authorized(next) || held || result.reasons.length
    || result.questions.length || result.picks.length !== 1 || result.fallback?.next().value || !completedFirst(world, saved.phase, spec))
    result.picks.length = 0;
  result.fallback = undefined;
}

function updateDemand(store: RunFileStore, deps: CrewDeps, next: string, paused: boolean, picked: number, released: number) {
  if (deps.machine?.automatic && (!picked && !paused || released)) {
    const directory = deps.machine.directory(dirname(dirname(dirname(store.path))));
    const withdraw = !paused && !picked ? { store, text: next } : undefined;
    recheckOffers(directory, { deps, withdraw });
  }
}

// What the last worker of each phase that is not started again said.
async function wordsOfStopped(ready: TickWorld["ready"], closed: ClosedWork, ports: TickPorts) {
  const words = new Map<Worker, string>();
  for (const { spec, phase } of ready) {
    const last = phase !== undefined && closed.stopped({ spec, phase }) ? closed.last({ spec, phase }) : undefined;
    const said = last?.session && await ports.lastWords?.({ id: last.session, title: last.title });
    if (last && said) words.set(last, said);
  }
  return words;
}
