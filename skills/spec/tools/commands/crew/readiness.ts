import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BoardInputs } from "../../board/inputs";
import { boardMe, loadObservedBoardInputs } from "../../board/load";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { ownerOf } from "../../core/people";
import { enrollmentScope } from "../../crew/background-enrollment";
import { branchHistory } from "../../crew/branch-history";
import { type CrewDeps, runFileName, runFileStore } from "../../crew/deps";
import { machineFree } from "../../crew/machine";
import { participants } from "../../crew/machine-participants";
import { nativeStops } from "../../crew/ordinary-recovery";
import { capacityFrom } from "../../crew/ordinary-capacity";
import { overseerLine, whoseRun } from "../../crew/overseer";
import { executionRoom } from "../../crew/reservations";
import { reservationOf } from "../../crew/reservations-document";
import { parseRunFile, type RunFile } from "../../crew/run-state";
import { boardSpecOffered, scopeWorld } from "../../crew/scope";
import { existingSpecBranches, specBranchRefusal } from "../../crew/spec-branch-start";
import { inFlightOverlaps } from "../../graph/overlap";
import { planWriteProblem } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";
import { sessionHost } from "../../runtime/crew-host";
import { legacyClaudeRef, ownSessionId } from "../../sessions/own";
import { boardCrewOn } from "./overseer";
import { selectionWorld } from "./tick-ports";
import { executions, selectWork } from "./tick-selection";

export async function observeRoom(root: string, spec: string | undefined, run: RunFile, deps: CrewDeps, resuming?: WorkerHandle) {
  const common = gitCommonDir(gitAt(root, deps.runner));
  if (!common.ok) throw Error(common.reason);
  const repository = common.value;
  const own = ownSessionId(deps.env);
  if (!deps.machine?.automatic || !own) throw Error("worker inventory unavailable");
  const machine = deps.machine.host;
  const directory = deps.machine.directory(repository);
  const session = sessionHost()?.own ?? legacyClaudeRef(own);
  const { previous, scope } = enrollmentScope(directory, repository, { machine, session }, deps);
  if ((!previous && (existsSync(join(directory, "crew-members.json")) || existsSync(stateDirIn(repository, "crew-machine.json"))))
    || (previous && (previous.machine !== machine || previous.claudeHome && previous.claudeHome !== scope.claudeHome)))
    throw Error("machine membership unverified");
  const records = participants(scope, "ordinary");
  const current = { repository, run: runFileName(spec), generation: "" };
  const stopped = await nativeStops(deps, records);
  const enrolled = previous?.claudeHome ? { ...scope, epoch: previous.epoch } : scope;
  const capacity = capacityFrom(enrolled, current, deps, run.caps, records, undefined, undefined, stopped);
  if (!capacity.ok) throw Error(capacity.reason);
  if (!records) throw Error("assignments unavailable");
  const workers = records.workers.get(repository);
  if (!workers) throw Error("assignments unavailable");
  if (resuming && !workers.some(row => row.state === "owned" && sameWorker(resuming, row.handle)))
    throw Error("Resume reservation changed");
  const counted = resuming ? workers.filter(row => reservationOf(row).launchKey !== resuming.reservation.launchKey) : workers;
  const room = executionRoom({ run: capacity.value, workers: counted }, machine);
  const out = executions([...records.launches.values()].filter(row => row.repository === repository));
  for (const row of workers) {
    const { target } = reservationOf(row);
    if (target.kind === "execute") out.push({ spec: target.spec, phase: target.id });
  }
  return { ...room, out, sources: capacity.value.sources };
}

async function startProblem(root: string, spec: string, inputs: BoardInputs, deps: CrewDeps) {
  const busy = boardCrewOn(root, deps, spec);
  if (busy) return busy;
  const plan = inputs.plans.joined(spec);
  if (plan?.spec.specBranch || !plan) return;
  const git = gitAt(root, deps.runner);
  const existing = existingSpecBranches(git, spec);
  if (!existing.ok) return existing.reason;
  const cutFrom = inputs.base.sha;
  const history = await branchHistory(git, root, deps.asyncRunner, cutFrom, spec, existing.value);
  if ("reason" in history) return history.reason;
  return specBranchRefusal({ spec, plan, specBranch: { cutFrom, shipAlone: [], isolated: history.isolated }, existing: existing.value });
}

function firstConflict(world: ReturnType<typeof selectionWorld>, spec: string) {
  for (const row of world.ready) {
    if (row.next !== "execute") return row.stale ?? row.next + " first";
    if (row.treeBusy) return row.phase + " tree busy · " + row.treeBusy;
    if (row.onlyOn || row.readyIn) return row.phase + " needs publication";
    if (!row.safe) {
      const clash = inFlightOverlaps(world.nodes, spec, new Set(row.sharesWith))[0];
      return row.phase + (clash ? " overlaps " + clash.other + " on " + clash.shared.join(", ") + ". Inspect the edits."
        : " waits for shared files");
    }
  }
}

const unavailable = (reason: string) => "Crew conditional · " + reason;

export async function crewPreview(root: string, spec: string, deps: CrewDeps, observed?: BoardInputs, proposed?: ReadonlyMap<string, import("../../plan/state-source").JoinedPlan>) {
  try {
    const own = ownSessionId(deps.env);
    const read = observed ? { ok: true as const, value: observed }
      : await loadObservedBoardInputs(root, { local: false, ownSessionId: own }, deps, deps.now());
    if (!read.ok) return unavailable(read.reason);
    const inputs = read.value;
    if (inputs.plans.record.kind === "read" && !inputs.plans.record.live) return unavailable("published board unavailable");
    const problem = planWriteProblem(root, inputs.plans, spec);
    if (problem) return unavailable(problem);
    if (inputs.base.fetch === "local" || !inputs.base.fetch.ok) return unavailable("published base unavailable");
    const node = inputs.nodes.get(spec);
    if (!node) return unavailable("plan not published");
    const store = runFileStore(root, deps.runner, spec);
    if (!store.ok) return unavailable(store.reason);
    const next = store.value.read();
    const run: RunFile = next === undefined ? { spec, runner: boardMe(root, deps.runner), state: "running",
      caps: loadSettings(root).crew, launched: [], unanswered: [] } : parseRunFile(next);
    if (run.state !== "running") return "Crew picks none · run " + run.state;
    if (!run.runner) return unavailable("verify the crew runner");
    if (!boardSpecOffered(node, run.runner)) return "Crew picks none · " + (node.meta.stale ?? "check owner or status") + " · " + (ownerOf(node.meta) ?? node.status);
    const missing = !node.specBranch && inputs.states.get(spec)?.phases.find(p => p.code && !p.done && !p.edges.pr);
    if (missing) return "Crew picks none · assign a lane to " + missing.id + " before starting";
    const issue = next === undefined ? await startProblem(root, spec, inputs, deps) : undefined;
    if (issue) return "Crew picks none · " + issue;
    const nodes = new Map(inputs.nodes);
    if (next === undefined && !node.specBranch) nodes.set(spec, { ...node, specBranch: { cutFrom: inputs.base.sha, shipAlone: [] } });
    const world = scopeWorld(selectionWorld({ ...inputs, nodes }, deps.now(), proposed), { spec });
    if (!world.sessions.ok) return unavailable(world.sessions.reason);
    const owner = whoseRun(run.overseer, world.sessions.value, own, root);
    if (owner.kind === "other") return "Crew picks none · " + overseerLine(owner)
      + (run.launched.length ? " · assigned " + run.launched.map(r => r.title).join(", ") : "");
    const room = await observeRoom(root, spec, run, deps);
    return describeSelection({ root, spec, run, next, deps, world, room, inputs });
  } catch (error) { return unavailable(String(error)); }
}

interface Preview {
  root: string;
  spec: string;
  run: RunFile;
  next?: string;
  deps: CrewDeps;
  world: ReturnType<typeof selectionWorld>;
  room: Awaited<ReturnType<typeof observeRoom>>;
  inputs: BoardInputs;
}

function describeSelection({ root, spec, run, next, deps, world, room, inputs }: Preview) {
  const slots = Math.min(room.slots, machineFree(room.machineBusy));
  const result = selectWork({ world, run, next: next ?? "", projectDir: root, deps, scope: { spec }, paused: false,
    source: inputs.plans.published, out: room.out, slots: room.slots });
  const eligible = result.picks.map(p => p.phase + ("relaunch" in p ? " (resume)" : ""));
  const picks = eligible.slice(0, slots);
  const held = new Set([...room.out.filter(p => p.spec === spec).map(p => p.phase),
    ...world.claims.flatMap(h => h.claim.spec === spec ? [h.claim.phase] : [])]);
  const reason = result.reasons[0] ?? (result.edits.size ? "waiting for a board edit" : undefined)
    ?? firstConflict(world, spec) ?? (!room.slots ? "crew capacity reached" : undefined);
  const question = result.questions[0];
  return ["Crew picks " + (picks.join(", ") || "none"),
    run.runner + " · " + slots + " free (" + room.slots + " crew, " + machineFree(room.machineBusy) + " machine)",
    eligible.length > slots ? "waiting for machine capacity · eligible " + eligible.slice(slots).join(", ") : undefined,
    !machineFree(room.machineBusy) ? room.sources?.join(" · ") : undefined,
    held.size ? "assigned " + [...held].join(", ") + " until close-out" : undefined, reason,
    question && (question.kind === "gate" ? "approval " : "decision ") + question.about,
    !inputs.plans.isJoined(spec) ? "conditional on board enrollment" : undefined].filter(Boolean).join(" · ");
}
