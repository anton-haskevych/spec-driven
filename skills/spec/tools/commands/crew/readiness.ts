import { observeRoom, capacityLine } from "./monitor-status";
import type { BoardInputs } from "../../board/inputs";
import { boardMe, loadObservedBoardInputs } from "../../board/load";
import { gitAt } from "../../core/git";
import { ownerOf } from "../../core/people";
import { branchHistory } from "../../crew/branch-history";
import { type CrewDeps, runFileStore } from "../../crew/deps";
import { machineFree } from "../../crew/machine";
import { overseerLine, whoseRun } from "../../crew/overseer";
import { decidedIn } from "../../crew/retirement";
import { uninspected } from "../../crew/plan-inspection";
import { inspectionIn, parseRunFile, type RunFile } from "../../crew/run-state";
import { boardSpecOffered, scopeWorld } from "../../crew/scope";
import { proposedShipAlone } from "../../ready/independent-groups";
import { neighborsOf } from "../../ready/neighbors";
import { existingSpecBranches, specBranchRefusal } from "../../crew/spec-branch-start";
import { inFlightOverlaps } from "../../graph/overlap";
import { planWriteProblem } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";
import { ownSessionId } from "../../sessions/own";
import { boardCrewOn } from "./overseer";
import { selectionWorld } from "./tick-ports";
import { selectWork } from "./tick-selection";
import { closedWork } from "../../crew/closed-work";
import { workersOf } from "../../crew/read-workers";
import { awaitedWork, readUnlanded } from "../../crew/held-work";

async function startProblem(root: string, spec: string, inputs: BoardInputs, deps: CrewDeps, shipAlone: string[]) {
  const busy = await boardCrewOn(root, deps, spec);
  if (busy) return busy;
  const plan = inputs.plans.joined(spec);
  if (plan?.spec.specBranch || !plan) return;
  const git = gitAt(root, deps.runner);
  const existing = existingSpecBranches(git, spec);
  if (!existing.ok) return existing.reason;
  const cutFrom = inputs.base.sha;
  const history = await branchHistory(git, root, deps.asyncRunner, cutFrom, spec, existing.value);
  if ("reason" in history) return history.reason;
  return specBranchRefusal({ spec, plan, specBranch: { cutFrom, shipAlone, isolated: history.isolated }, existing: existing.value,
    graph: { nodes: inputs.nodes, neighbors: neighborsOf(inputs.nodes, folder => inputs.states.get(folder.name) ?? inputs.plans.state(folder)) } });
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
    const state = inputs.states.get(spec);
    const shipAlone = next === undefined && state && !node.specBranch ? proposedShipAlone(state, inputs.nodes, proposed?.get(spec) ?? inputs.plans.joined(spec),
      neighborsOf(inputs.nodes, folder => inputs.states.get(folder.name) ?? inputs.plans.state(folder))) : [];
    const issue = next === undefined ? await startProblem(root, spec, inputs, deps, shipAlone) : undefined;
    if (issue) return "Crew picks none · " + issue;
    const nodes = new Map(inputs.nodes);
    if (next === undefined && !node.specBranch) nodes.set(spec, { ...node, specBranch: { cutFrom: inputs.base.sha, shipAlone } });
    const world = scopeWorld(selectionWorld({ ...inputs, nodes }, deps.now(), proposed), { spec });
    if (!world.sessions.ok) return unavailable(world.sessions.reason);
    const room = await observeRoom(root, spec, run, deps, store.value, next);
    if (store.value.read() !== next) return unavailable("run changed during observation");
    const owner = whoseRun(run.overseer, world.sessions.value, own, root);
    if (owner.kind === "other") return "Crew picks none · " + overseerLine(owner)
      + (run.launched.length ? " · assigned " + run.launched.map(r => r.title).join(", ") : "") + " · " + capacityLine(room);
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
  const slots = Math.min(room.slots, room.available);
  const unlanded = readUnlanded(deps, { projectDir: root, repository: room.repository, records: room.records, world, specs: [spec] });
  const awaited = awaitedWork(room.holds, room.records, unlanded);
  const text = next ?? "";
  const notRead = uninspected(inspectionIn(text), world, spec);
  const result = selectWork({ world, run, unread: notRead, projectDir: root, deps, scope: { spec }, paused: false,
    source: inputs.plans.published, holds: room.holds, awaited, slots: room.slots,
    closed: { ...closedWork(workersOf(room.repository), unlanded), ...decidedIn(text) } });
  const eligible = result.picks.map(p => p.phase + ("relaunch" in p ? " (resume)" : ""));
  const picks = eligible.slice(0, slots);
  const held = new Set([...awaited.filter(p => p.spec === spec).map(p => p.phase),
    ...world.claims.flatMap(h => h.claim.spec === spec ? [h.claim.phase] : [])]);
  const reason = result.reasons[0] ?? (result.edits.size ? "waiting for a board edit" : undefined)
    ?? firstConflict(world, spec) ?? (!room.slots ? "crew capacity reached" : undefined);
  const question = result.questions[0];
  const unread = notRead.filter(({ phase }) => !held.has(phase));
  return ["Crew picks " + (picks.join(", ") || "none"),
    run.runner + " · " + slots + " free (" + room.slots + " crew, " + machineFree(room.machineBusy) + " machine)", capacityLine(room),
    eligible.length > slots ? "waiting for machine capacity · eligible " + eligible.slice(slots).join(", ") : undefined,
    !machineFree(room.machineBusy) ? room.sources?.join(" · ") : undefined,
    held.size ? "assigned " + [...held].join(", ") + " until close-out" : undefined, reason,
    unread.length ? "read before they start · " + unread.map(({ phase, changed }) => phase + ": " + changed.join("; ")).join(" · ") : undefined,
    question && (question.kind === "gate" ? "approval " : "decision ") + question.about,
    !inputs.plans.isJoined(spec) ? "conditional on board enrollment" : undefined].filter(Boolean).join(" · ");
}
