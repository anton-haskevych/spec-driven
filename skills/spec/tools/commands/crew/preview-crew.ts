import { isBaseGoodToShow, type BoardInputs } from "../../board/inputs";
import { isGoodToShow } from "../../record/read";
import { boardMe, loadBoardInputs } from "../../board/load";
import type { SpecNode } from "../../graph/nodes";
import { renderPreview } from "./render-preview";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { atWorkNow } from "../../crew/at-work";
import { factsOf, termsOf, type CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps, CrewObservation } from "../../crew/deps";
import { listedTips } from "../../crew/listed-branches";
import { stuckOn } from "../../crew/publication";
import { whoDirects } from "../../crew/who-directs";
import { uninspected } from "../../crew/plan-inspection";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import type { Place } from "../../crew/rules/cloud-places";
import { phasesOnSlots, type CrewRun, type Crews } from "../../crew/rules/crews";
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
  return renderPreview(await recommendCrew(root, spec, crews, deps, given));
}

export type Recommendation =
  | { kind: "paused"; run: CrewRun; rows: Crews }
  | { kind: "unavailable"; node: SpecNode }
  | { kind: "missingLane"; phase: string }
  | { kind: "blocked"; reason: string }
  | { kind: "directed"; directing: Extract<ReturnType<typeof whoDirects>, { kind: "other" }>; facts: CrewFacts }
  | Awaited<ReturnType<typeof choose>>;

export async function recommendCrew(root: string, spec: string, crews: ProjectCrews, deps: Reads, given: Previewed = {}): Promise<Result<Recommendation>> {
  try {
    return await pickedNow(root, spec, crews, deps, given);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

async function pickedNow(root: string, spec: string, crews: ProjectCrews, deps: Reads, { board, proposed }: Previewed): Promise<Result<Recommendation>> {
  if (crews.notMoved) return { ok: false, reason: crews.notMoved.why };
  const own = ownSessionId(deps.env);
  const read = board ? { ok: true as const, value: board } : await loadBoardInputs(root, { local: false, ownSessionId: own, names: [spec], readNow: "nothing", onlyShows: true, turnsLater: true }, deps, deps.now());
  if (!read.ok) return read;
  const inputs = read.value;
  const problem = unpublished(root, spec, inputs), node = inputs.nodes.get(spec);
  if (problem || !node) return { ok: false, reason: problem ?? "plan not published" };
  const decision = (value: Recommendation) => ({ ok: true as const, value });

  const rows = crews.store.read();
  const known = crewOn(rows, crews, spec);
  const open = known?.state === "finished" ? undefined : known;
  if (open?.state === "paused") return decision({ kind: "paused", run: open, rows });
  const run = open ?? newCrew(root, spec, crews, deps);
  const facts: CrewFacts = open ? factsOf(crews, open.id, rows) : { run, crews: rows, notes: {}, questions: [], instructions: [] };
  if (!run.runner) return { ok: false, reason: "verify the crew runner" };
  if (!boardSpecOffered(node, run.runner)) return decision({ kind: "unavailable", node });
  const state = inputs.states.get(spec);
  const missing = !node.specBranch && state?.phases.find(({ code, done, edges }) => code && !done && !edges.pr);
  if (missing) return decision({ kind: "missingLane", phase: missing.id });

  const nodes = new Map(inputs.nodes);
  if (!open && !node.specBranch && state) {
    const shipAlone = proposedShipAlone(state, inputs.nodes, proposed?.get(spec) ?? inputs.plans.joined(spec), neighborsOf(inputs.nodes, ({ name }) => inputs.states.get(name)));
    const issue = onTheBoardsCrew(rows, run) ?? await branchProblem(root, spec, inputs, deps, shipAlone);
    if (issue) return decision({ kind: "blocked", reason: issue });
    nodes.set(spec, { ...node, specBranch: { cutFrom: inputs.base.sha, shipAlone } });
  }
  // It only shows what would start, so it asks nobody.
  const world = { ...scopeWorld(selectionWorld({ ...inputs, nodes }, deps.now(), proposed, spec), { spec }), origin: listedTips(gitAt(root, deps.runner)) };
  if (!world.sessions.ok) return world.sessions;
  const directing = whoDirects(run.overseer, world.sessions.value, own);
  if (directing.kind === "other") return decision({ kind: "directed", directing, facts });
  return { ok: true, value: await choose({ root, spec, crews, deps, facts, world, inputs }) };
}

function unpublished(root: string, spec: string, { plans, base }: BoardInputs): string | undefined {
  if (plans.record.kind === "read" && !isGoodToShow(plans.record)) return "published board unavailable";
  return planWriteProblem(root, plans, spec) ?? (!isBaseGoodToShow(base) ? "published base unavailable" : undefined);
}

function newCrew(root: string, spec: string, { project, commonDir }: ProjectCrews, deps: Reads): CrewRun {
  const { workers, babysitters } = loadSettings(root, deps.runner).crew;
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

async function choose({ root, spec, crews, deps, facts, world, inputs }: Preview) {
  const { run } = facts;
  const workers = facts.crews.workers.filter(({ project }) => project === run.project);
  const seen = await seenNow(crews, deps, workers);
  const others = atWorkNow({ workers, seen, world, specs: [spec], root, runner: deps.runner });
  const room = Math.max(0, run.workers - phasesOnSlots({ workers }, run));
  const ahead = facts.crews.queue.places.filter(({ demand }) => demand.crew !== run.id).length;
  const slots = Math.min(room, Math.max(0, freeSlots(facts.crews).length - ahead));
  const notRead = uninspected(inspectionOf(facts), world, spec);
  const observedPlans = inputs.plans.published ?? inputs.plans, { record } = observedPlans;
  const { cloud, places, moves, result } = await initialPicks({ world, run: termsOf(facts), unread: notRead, projectDir: root, deps, scope: { spec }, paused: false, observedPlans, unsent: record.kind === "read" ? stuckOn(record.unsent ?? [], record.view) : undefined,
    holds: others.holds.filter(({ target }) => target.kind === "execute"), awaited: others.awaited, slots: room, closed: others.closed }, run, workers, crews.hub);
  const at = (place: Place) => result.picks.filter(pick => (places?.placeOf(pick) ?? "here") === place);
  const eligible = at("here"), inCloud = at("cloud");
  const assigned = new Set([...others.awaited, ...others.holds.map(({ target }) => ({ spec: target.spec, phase: target.id })),
    ...world.claims.map(({ claim }) => claim)].filter(work => work.spec === spec).map(({ phase }) => phase));
  const reason = result.reasons[0] ?? firstConflict(world, spec)
    ?? (!room && !moves.picks.length && !inCloud.length ? "crew capacity reached" : undefined);
  return {
    kind: "picks" as const, facts, here: eligible.slice(0, slots), waiting: eligible.slice(slots), inCloud, moves,
    stays: places?.waiting(), cloudHold: cloud.held, assigned: [...assigned], reason, question: result.questions[0],
    unread: notRead.filter(({ phase }) => !assigned.has(phase)), needsEnrollment: !inputs.plans.isJoined(spec),
  };
}
