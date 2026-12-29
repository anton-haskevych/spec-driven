import type { BoardInputs } from "../../board/inputs";
import { boardMe, loadBoardInputs } from "../../board/load";
import { ownerOf } from "../../core/people";
import type { Result } from "../../core/result";
import { atWorkNow } from "../../crew/at-work";
import { factsOf, termsOf, type CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps, CrewObservation } from "../../crew/deps";
import { MACHINE_WORKERS } from "../../crew/machine";
import { overseerLine } from "../../crew/overseer";
import { whoDirects } from "../../crew/who-directs";
import { uninspected } from "../../crew/plan-inspection";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import type { Place } from "../../crew/rules/cloud-places";
import { cloudKey, occupies, phasesOnSlots, type CrewRun, type Crews } from "../../crew/rules/crews";
import { refillText } from "../../crew/rules/refill";
import { APP_NAMES } from "../../runtime/identity";
import { freeSlots } from "../../crew/rules/slots";
import { onTheBoardsCrew } from "../../crew/rules/starting";
import { boardSpecOffered, scopeWorld } from "../../crew/scope";
import type { JoinedPlan } from "../../plan/state-source";
import { planWriteProblem } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";
import { proposedShipAlone } from "../../ready/independent-groups";
import { neighborsOf } from "../../ready/neighbors";
import { ownSessionId } from "../../sessions/own";
import { inspectionOf } from "./asking-crew";
import { branchProblem, firstConflict } from "./before-start";
import { stayLine } from "./cloud-filling";
import { seenNow } from "./worker-observation";
import { selectionWorld } from "./tick-ports";
import { initialPicks } from "./cloud-moves";

type Reads = CrewObservation & Pick<CrewDeps, "asyncRunner">;

// What the crew on one spec would start now, also before there is one, and with a plan that was only proposed.

export interface Previewed {
  // The board, when somebody read it already.
  board?: BoardInputs;
  proposed?: ReadonlyMap<string, JoinedPlan>;
}

export async function previewCrew(root: string, spec: string, crews: ProjectCrews, deps: Reads, given: Previewed = {}): Promise<string> {
  try {
    const found = await pickedNow(root, spec, crews, deps, given);
    return found.ok ? found.value : `Crew conditional · ${found.reason}`;
  } catch (error) {
    return `Crew conditional · ${error instanceof Error ? error.message : String(error)}`;
  }
}

async function pickedNow(root: string, spec: string, crews: ProjectCrews, deps: Reads, { board, proposed }: Previewed): Promise<Result<string>> {
  if (crews.notMoved) return { ok: false, reason: crews.notMoved.why };
  const own = ownSessionId(deps.env);
  const read = board ? { ok: true as const, value: board } : await loadBoardInputs(root, { local: false, ownSessionId: own, names: [spec] }, deps, deps.now());
  if (!read.ok) return read;
  const inputs = read.value;
  const problem = unpublished(root, spec, inputs), node = inputs.nodes.get(spec);
  if (problem || !node) return { ok: false, reason: problem ?? "plan not published" };
  const none = (why: string) => ({ ok: true, value: `Crew picks none · ${why}` } as const);

  const rows = crews.store.read();
  const known = crewOn(rows, crews, spec);
  const open = known?.state === "finished" ? undefined : known;
  if (open?.state === "paused") return none(["the crew is paused", cloudLine(open, rows)].filter(Boolean).join(" · "));
  const run = open ?? newCrew(root, spec, crews, deps);
  const facts: CrewFacts = open ? factsOf(crews, open.id, rows) : { run, crews: rows, notes: {}, questions: [], instructions: [] };
  if (!run.runner) return { ok: false, reason: "verify the crew runner" };
  if (!boardSpecOffered(node, run.runner)) return none(`${node.meta.stale ?? "check owner or status"} · ${ownerOf(node.meta) ?? node.status}`);
  const state = inputs.states.get(spec);
  const missing = !node.specBranch && state?.phases.find(({ code, done, edges }) => code && !done && !edges.pr);
  if (missing) return none(`assign a lane to ${missing.id} before starting`);

  const nodes = new Map(inputs.nodes);
  if (!open && !node.specBranch && state) {
    const shipAlone = proposedShipAlone(state, inputs.nodes, proposed?.get(spec) ?? inputs.plans.joined(spec), neighborsOf(inputs.nodes, ({ name }) => inputs.states.get(name)));
    const issue = onTheBoardsCrew(rows, run) ?? await branchProblem(root, spec, inputs, deps, shipAlone);
    if (issue) return none(issue);
    nodes.set(spec, { ...node, specBranch: { cutFrom: inputs.base.sha, shipAlone } });
  }
  const world = scopeWorld(selectionWorld({ ...inputs, nodes }, deps.now(), proposed, spec), { spec });
  if (!world.sessions.ok) return world.sessions;
  const directing = whoDirects(run.overseer, world.sessions.value, own);
  if (directing.kind === "other") return none(`${overseerLine(directing)} · ${slotsLine(facts)}`);
  return { ok: true, value: await describe({ root, spec, crews, deps, facts, world, inputs }) };
}

function unpublished(root: string, spec: string, { plans, base }: BoardInputs): string | undefined {
  if (plans.record.kind === "read" && !plans.record.live) return "published board unavailable";
  return planWriteProblem(root, plans, spec) ?? (base.fetch === "local" || !base.fetch.ok ? "published base unavailable" : undefined);
}

function newCrew(root: string, spec: string, { project, commonDir }: ProjectCrews, deps: Reads): CrewRun {
  const { workers, babysitters } = loadSettings(root).crew;
  return { id: "not started", project, commonDir, spec, runner: boardMe(root, deps.runner) ?? "", state: "running", workers, babysitters, startedAt: deps.now().getTime() };
}

interface Preview {
  root: string;
  spec: string;
  crews: ProjectCrews;
  deps: Reads;
  facts: CrewFacts;
  world: ReturnType<typeof selectionWorld>;
  inputs: BoardInputs;
}

async function describe({ root, spec, crews, deps, facts, world, inputs }: Preview): Promise<string> {
  const { run } = facts;
  const workers = facts.crews.workers.filter(({ project }) => project === run.project);
  const seen = await seenNow(crews, deps, workers);
  const others = atWorkNow({ workers, seen, world, specs: [spec], root, runner: deps.runner });
  const room = Math.max(0, run.workers - phasesOnSlots({ workers }, run));
  const ahead = facts.crews.queue.places.filter(({ demand }) => demand.crew !== run.id).length;
  const slots = Math.min(room, Math.max(0, freeSlots(facts.crews).length - ahead));
  const notRead = uninspected(inspectionOf(facts), world, spec);
  const { cloud, places, moves, result } = await initialPicks({ world, run: termsOf(facts), unread: notRead, projectDir: root, deps, scope: { spec }, paused: false, observedPlans: inputs.plans.published ?? inputs.plans,
    holds: others.holds.filter(({ target }) => target.kind === "execute"), awaited: others.awaited, slots: room, closed: others.closed }, run, workers);
  const named = (place: Place) => result.picks.filter((pick) => (places?.placeOf(pick) ?? "here") === place).map((pick) => pick.phase + ("relaunch" in pick ? " (resume)" : ""));
  const moving = moves.picks.map(p => p.phase + " (move) · " + APP_NAMES[cloudKey(p.move.worker.moveToCloud?.destination?.host ?? "claude")]);
  const eligible = named("here"), inCloud = named("cloud"), stays = places && stayLine(places.waiting(), run);
  const held = new Set([...others.awaited, ...others.holds.map(({ target }) => ({ spec: target.spec, phase: target.id })), ...world.claims.map(({ claim }) => claim)].filter((work) => work.spec === spec).map(({ phase }) => phase));
  const unread = notRead.filter(({ phase }) => !held.has(phase));
  const [question] = result.questions;
  return [`Crew picks ${eligible.slice(0, slots).join(", ") || "none"}`, ...moving, inCloud.length && `in the cloud ${inCloud.join(", ")}`, run.runner, slotsLine(facts),
    eligible.length > slots && `waiting for a slot · eligible ${eligible.slice(slots).join(", ")}`,
    held.size && `assigned ${[...held].join(", ")} until close-out`,
    stays, cloud.held, ...moves.waits,
    result.reasons[0] ?? firstConflict(world, spec) ?? (!room && !moving.length && !inCloud.length && "crew capacity reached"),
    unread.length && `read before they start · ${unread.map(({ phase, changed }) => `${phase}: ${changed.join("; ")}`).join(" · ")}`,
    question && `${question.kind === "gate" ? "approval" : "decision"} ${question.about}`,
    !inputs.plans.isJoined(spec) && "conditional on board enrollment"].filter(Boolean).join(" · ");
}

function cloudLine(run: CrewRun, crews: Crews): string {
  const active = crews.workers.filter(w => w.run === run.id && w.cloud && occupies(w));
  return [refillText(run), ...active.map(w => `${w.state} ${w.target} · ${APP_NAMES[cloudKey(w.host)]}`)].filter(Boolean).join(" · ");
}

function slotsLine({ run, crews }: CrewFacts): string {
  const place = crews.queue.places.findIndex(({ demand }) => demand.crew === run.id);
  return [`${MACHINE_WORKERS - freeSlots(crews).length} of ${MACHINE_WORKERS} slots busy${place < 0 ? "" : `, place ${place + 1} in line`}`, cloudLine(run, crews)].filter(Boolean).join(" · ");
}
