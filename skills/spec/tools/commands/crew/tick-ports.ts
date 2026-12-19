import { betweenWrites } from "../../workspaces/admission";
import { ghClient, prLookup } from "../../pr/gh";
import type { BoardInputs } from "../../board/inputs";
import { crewRuntime } from "./runtime";
import { buildBoard } from "../../board/lanes";
import { loadBoardInputs } from "../../board/load";
import type { Result } from "../../core/result";
import { closeOut } from "../../crew/close-out-run";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { openSpecRuns } from "../../crew/scope";
import { planShapeOf } from "../../plan/plan-diff";
import { noticePlanChange, planMemoryFor } from "../../plan/plan-version";
import type { PlanSource } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { questionRows } from "../../questions/list";
import { recordViewOf } from "../../record/read";
import type { LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";
import { launchCrewSession } from "./launch-session";
import type { TickPorts } from "./tick";

export function systemTickPorts(projectDir: string, store: RunFileStore, deps: CrewDeps): TickPorts {
  return {
    async world(spec) {
      const own = ownSessionId(deps.env);
      const inputs = await betweenWrites(() => loadBoardInputs(projectDir, { local: false, ...(own ? { ownSessionId: own } : {}) }, deps));
      if (!inputs.ok) return inputs;
      const world = selectionWorld(inputs.value, deps.now());
      const planChange = spec === undefined ? undefined : planChangeOf(spec, inputs.value.plans, deps);
      return { ok: true, value: { ...world, ...(planChange ? { planChange } : {}) } };
    },
    lookup: branch => prLookup(ghClient(projectDir, deps.runner), branch),
    overseen: () => openSpecRuns(projectDir, deps.runner),
    agents: () => deps.agents(),
    closeOut: (entry, agents, world) => closeOut(entry, {
      ...world, agents, report: crewRuntime(deps).report, runner: deps.runner,
    }),
    stop: crewRuntime(deps).stop,
    launch: (request) => launchCrewSession(request, store, deps, deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps())))),
  };
}

function planChangeOf(spec: string, plans: PlanSource, deps: CrewDeps): string | undefined {
  const memory = planMemoryFor(deps.env);
  const joined = plans.joined(spec);
  return memory && joined ? noticePlanChange(memory, spec, planShapeOf(joined)) : undefined;
}

export function selectionWorld(inputs: BoardInputs, now: Date, proposed?: ReadonlyMap<string, import("../../plan/state-source").JoinedPlan>) {
  const sessions: Result<LiveSession[]> = inputs.sessions === "local" ? { ok: false, reason: "sessions not read" } : inputs.sessions;
  const view = recordViewOf(inputs.plans.record);
  const questions = (view ? questionRows(view) : []).filter(q => !proposed?.has(q.spec));
  for (const [spec, plan] of proposed ?? []) {
    for (const q of plan.questions ?? []) if (!q.answer) questions.push({ ...q, spec, version: "proposed" });
  }
  const { states, nodes, prs } = inputs;
  const layouts = new Map([...states].map(([name, state]) => [name, specLayout(state, nodes.get(name)?.specBranch)]));
  const phaseTasks = (name: string, phase: string) => inputs.plans.joined(name)?.phases.find((doc) => doc.id === phase)?.tasks;
  return { prs: prs !== "local" && prs.ok ? prs.value : [], plans: inputs.plans, sessions, nodes, claims: inputs.claims,
    joinedActivity: inputs.joinedActivity, ready: buildBoard(inputs, now).lanes.ready, states, layouts, phaseTasks, questions };
}
