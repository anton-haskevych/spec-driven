import { codexThread } from "../../runtime/identity";
import { betweenWrites } from "../../workspaces/admission";
import { ghClient, prLookup } from "../../pr/gh";
import type { BoardInputs } from "../../board/inputs";
import { crewCandidates } from "../../board/lanes";
import { splitKey } from "../../core/row-key";
import { loadObservedBoardInputs, loadBoardInputs } from "../../board/load";
import type { Result } from "../../core/result";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { openSpecRuns } from "../../crew/scope";
import { planShapeOf } from "../../plan/plan-diff";
import { noticePlanChange, planMemoryFor } from "../../plan/plan-version";
import type { PlanSource } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { questionRows } from "../../questions/list";
import { recordViewOf } from "../../record/read";
import type { KnownWorker } from "../../runtime/worker-host";
import type { LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";
import { launchCrewSession } from "./launch-session";
import type { TickPorts } from "./tick";

const hostOf = (deps: CrewDeps, { id }: KnownWorker) => deps.hosts[codexThread(id) === undefined ? "claude" : "codex"];

// The board and GitHub as a tick reads them. A background look writes nothing.
export function systemBoards(projectDir: string, deps: CrewDeps, background: boolean): Pick<TickPorts, "world"> & Required<Pick<TickPorts, "lookup">> {
  return {
    async world(spec) {
      const own = ownSessionId(deps.env);
      const inputs = await betweenWrites(() => (background ? loadObservedBoardInputs : loadBoardInputs)(projectDir, { local: false, reviews: true, ...(own ? { ownSessionId: own } : {}) }, deps));
      if (!inputs.ok) return inputs;
      const world = selectionWorld(inputs.value, deps.now());
      const planChange = spec === undefined ? undefined : planChangeOf(spec, inputs.value.plans, deps);
      return { ok: true, value: { ...world, ...(planChange ? { planChange } : {}) } };
    },
    lookup: branch => prLookup(ghClient(projectDir, deps.runner), branch),
  };
}

export function systemTickPorts(projectDir: string, store: RunFileStore, deps: CrewDeps): TickPorts {
  return {
    ...systemBoards(projectDir, deps, !!deps.pass),
    overseen: () => openSpecRuns(projectDir, deps.runner),
    lastWords: worker => hostOf(deps, worker).lastWords(worker),
    stop: worker => hostOf(deps, worker).stop(worker),
    launch: (request) => launchCrewSession(request, store, deps, deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps())))),
  };
}

function planChangeOf(spec: string, plans: PlanSource, deps: CrewDeps): string | undefined {
  const memory = planMemoryFor(deps.env);
  const joined = plans.joined(spec);
  return memory && joined ? noticePlanChange(memory, spec, planShapeOf(joined)) : undefined;
}

function publishedHandoffs(inputs: BoardInputs) {
  const paths = new Map<string, string>();
  const published = inputs.plans.published ?? inputs.plans;
  if (published.record.kind !== "read" || !published.record.live) return paths;
  for (const [key, activity] of inputs.joinedActivity) {
    const [path] = activity.wipIn;
    if (!path || activity.wipIn.length !== 1 || activity.tickedIn.length || activity.built) continue;
    const { spec, phase } = splitKey(key);
    const doc = published.joined(spec)?.phases.find(p => p.id === phase);
    if (!doc?.code || !doc.handoff || doc.retired || doc.deployed || !doc.tasks.some(t => t.done)
      || !doc.tasks.some(t => !t.done) || doc.tasks.some(t => t.unpushed)) continue;
    const handedOff = Date.parse(doc.handoff.at);
    if (!Number.isFinite(handedOff) || doc.tasks.some(t => t.doneAt && Date.parse(t.doneAt) > handedOff)) continue;
    if (inputs.claims.some(h => h.claim.workspace === path || (h.claim.spec === spec && h.claim.phase === phase))) continue;
    paths.set(key, path);
  }
  return paths;
}

export function selectionWorld(inputs: BoardInputs, now: Date, proposed?: ReadonlyMap<string, import("../../plan/state-source").JoinedPlan>) {
  const sessions: Result<LiveSession[]> = inputs.sessions === "local" ? { ok: false, reason: "sessions not read" } : inputs.sessions;
  const view = recordViewOf(inputs.plans.record);
  const questions = (view ? questionRows(view) : []).filter(q => !proposed?.has(q.spec));
  for (const [spec, plan] of proposed ?? []) {
    for (const q of plan.questions ?? []) if (!q.answer) questions.push({ ...q, spec, version: "proposed" });
  }
  const { states, nodes, prs } = inputs;
  const handoffs = publishedHandoffs(inputs);
  const layouts = new Map([...states].map(([name, state]) => [name, specLayout(state, nodes.get(name)?.specBranch)]));
  const phaseTasks = (name: string, phase: string) => inputs.plans.joined(name)?.phases.find((doc) => doc.id === phase)?.tasks;
  return { claimSample: inputs.claimSample, owedMerges: inputs.owedMerges, prFailure: prs !== "local" && !prs.ok ? prs.reason : undefined,
    prs: prs !== "local" && prs.ok ? prs.value : [], plans: inputs.plans, sessions, nodes, claims: inputs.claims,
    handoffs, joinedActivity: inputs.joinedActivity, ready: crewCandidates(inputs, now, new Set(handoffs.keys())), states, layouts, phaseTasks, questions };
}
