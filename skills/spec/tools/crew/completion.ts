import { CLAIM_REFS } from "../claims/remote-payload";
import { knownClaims } from "../claims/on-this-computer";
import type { HeldClaim } from "../claims/rules";
import { gitAt } from "../core/git";
import { openPark } from "../core/park";
import { remoteGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import { approvalTask } from "../core/gate";
import { waitsBySpec } from "../core/phase-needs";
import { holdsSpecOpen, requiredChecks } from "../core/spec-completion";
import { phaseFinished, type PhaseState, type SpecState } from "../core/spec-state";
import { phasesToShip, type HeadEvidence } from "../plan/delivery-history";
import { type PrDoc } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { specPlanProblems } from "../plan/docs/spec-plan";
import { localHeads } from "../plan/merge-proof";
import type { PlanSource } from "../plan/read-plans";
import { remainingWork } from "../plan/remaining";
import { phaseDocDone, type JoinedPlan } from "../plan/state-source";
import { HOLD_LABEL, type PrRow } from "../pr/checks/rollup";
import { specLayout, type SpecLayout } from "../pr/groups";
import { RECORD_REF } from "../record/layout";
import type { SpecNode } from "../graph/nodes";
import { readySet } from "../ready/ready-set";
import { whyNoWorker } from "../ready/who-runs";
import type { ClosedWork } from "./closed-work";
import type { CrewDeps } from "./deps";
import type { Pick as Work } from "./pick";
import type { LandedWorld } from "./read-landed-work";
import { unlandedReason, type UnlandedPhase } from "./landed-work";
import { unpublishedPlan } from "./worker-progress";

interface Evidence {
  plans?: PlanSource;
  prs?: readonly PrRow[];
  claims: readonly HeldClaim[];
  states: ReadonlyMap<string, SpecState>;
  questions?: readonly { spec: string; answer?: unknown }[];
  unlanded: readonly UnlandedPhase[];
}

export function deliveryGroups(layout: SpecLayout) {
  const groups = [...layout.groups].flatMap(([group, g]) => g.base.kind !== "default" ? [] :
    [{ group, branch: g.branch, phases: g.phases, final: false }]);
  if (layout.finalPr?.phases.length) groups.push({ group: DEFAULT_PR_GROUP,
    branch: layout.finalPr.head, phases: layout.finalPr.phases, final: true });
  return groups;
}

// A held PR is out of the crew's hands until its reviewer decided. Then somebody has to merge it or change it.
export function delivered(doc: PrDoc | undefined, rows: readonly PrRow[], ship?: string) {
  if (!doc) return false;
  if (doc.state === "merged") return true;
  const row = rows.find(p => p.branch === doc.branch && p.number === doc.number);
  const isDecided = row?.review === "approved" || row?.review === "changes-requested";
  return ship !== "auto" && !isDecided && row?.state === "OPEN" && !row.draft && row.headRefOid === doc.headRefOid
    && !!row.headRefOid && !!row.labels?.includes(HOLD_LABEL) && row.checks?.verdict.kind === "green";
}

const UNDER_WAY: ReadonlySet<string> = new Set(["draft", "open", "green"]);

// Nothing finished in this group is left for another PR. A merged PR delivers what was in it, not what came later.
export function groupDelivered(doc: PrDoc | undefined, phases: readonly { id: string }[], source: { evidence?: HeadEvidence; plan?: JoinedPlan; docs?: readonly PrDoc[]; rows: readonly PrRow[] }) {
  const { plan, docs, rows } = source;
  if (!plan || (doc && UNDER_WAY.has(doc.state))) return delivered(doc, rows, plan?.spec.ship);
  return phasesToShip(phases, plan, docs, source.evidence).length === 0;
}

function deliveryProblem(state: SpecState, plans: PlanSource, rows: readonly PrRow[], evidence: HeadEvidence) {
  const spec = state.spec.name;
  const plan = plans.joined(spec);
  const layout = specLayout(state, plan?.spec.specBranch);
  const docs = plans.prs(spec);
  for (const { group, branch, phases } of deliveryGroups(layout)) {
    const doc = docs?.find(p => p.group === group && p.branch === branch);
    if (!groupDelivered(doc, phases, { plan, docs, rows, evidence })) return "PR delivery unverified for " + branch;
  }
}

function needsDelivery(phase: Pick<PhaseState, "id" | "work" | "code" | "gate">, checks?: ReadonlySet<string>) {
  return phase.code || !!phase.gate || (phase.work !== "setup" && holdsSpecOpen({ work: phase.work, required: checks?.has(phase.id) }));
}

export function finishedLine(spec: string, source: PlanSource | undefined) {
  const plans = source?.published ?? source;
  const plan = plans?.joined(spec);
  const left = plan && remainingWork(plan, plans?.prs(spec));
  return `Finished: ${spec} delivered, run ended` + (left?.length ? ". Left: " + left.join(", ") : "");
}

// Open setup and checks are no obligation of the crew's. But whatever a worker could do now, also when it has to be named, would
// find no crew any more. What was tried in vain or stopped by a person doesn't count.
export function hasWorkForCrew(spec: string, world: ReadyWorld, closed: Pick<ClosedWork, "stopped" | "stoodDown">): boolean {
  return workersCouldDo(spec, world).some((work) => !closed.stopped(work) && !closed.stoodDown(work));
}

export function stoppedWork(spec: string, world: ReadyWorld, closed: Pick<ClosedWork, "stopped" | "stoodDown">): Work[] {
  return workersCouldDo(spec, world).filter((work) => closed.stopped(work) && !closed.stoodDown(work));
}

type ReadyWorld = Pick<LandedWorld, "states"> & { nodes?: ReadonlyMap<string, SpecNode> };

function workersCouldDo(spec: string, { states, nodes }: ReadyWorld): Work[] {
  const state = states.get(spec);
  if (!state || !nodes) return [];
  return readySet(state, nodes).ready.filter((phase) => !whyNoWorker(spec, phase, { place: "here", by: "named" })).map(({ id }) => ({ spec, phase: id }));
}

// The board display tolerates offline reads and hides unreadable phases. Neither is completion evidence.
export function completionProblem(spec: string, world: Evidence, root: string, deps: CrewDeps) {
  const { states, claims } = world;
  const plans = world.plans?.published ?? world.plans;
  const state = states.get(spec);
  const checks = state?.phases.some(p => p.work === "check") ? requiredChecks(waitsBySpec(states)).get(spec) : undefined;
  if (!state?.phases.length || state.phases.some(p => p.pendingPush || p.openAfterDeploy || (needsDelivery(p, checks) && !phaseFinished(p)))) return "unfinished phase";
  if (claims.some(h => h.claim.spec === spec)) return "outstanding assignment";
  if (world.questions?.some(q => q.spec === spec && !q.answer) || state.inFlight?.some(n => openPark(n.text)))
    return "unanswered question";
  const [waiting] = world.unlanded.filter(work => work.spec === spec);
  if (waiting) return "phase " + waiting.phase + ": " + unlandedReason(spec, waiting.landed);
  if (!plans) return "published plan unavailable";
  const git = gitAt(root, deps.runner);
  const problem = unpublishedPlan(plans, git, root, spec);
  if (problem) return problem;
  const plan = plans.joined(spec);
  if (!plan) return "published plan unavailable";
  const invalid = specPlanProblems(plan.spec, plan.phases)[0];
  if (invalid) return invalid;
  if (plan.questions?.some(q => !q.answer) || plan.phases.some(p => p.parks?.some(q => !q.answer))) return "unanswered question";
  if (plan.phases.some(p => !p.retired && p.tasks.some(t => !t.done && approvalTask(t)))) return "outstanding approval";
  if (plan.phases.some(p => p.tasks.some(t => t.unpushed) || (!p.retired && needsDelivery(p, checks) && !phaseDocDone(p)))) return "unfinished publication";
  const delivery = deliveryProblem(state, plans, world.prs ?? [], localHeads(git));
  if (delivery) return delivery;
  const known = knownClaims(git);
  if (!known.ok || known.value.some(claim => claim.spec === spec)) return "local ownership unresolved";
  const tip = plans.record.kind === "read" && plans.record.view.tip;
  const remote = remoteGit(git).listRefs([RECORD_REF, CLAIM_REFS + "/" + spec + "/*"], NETWORK);
  if (!tip || tip.kind !== "at" || !remote.ok || remote.value.size !== 1 || remote.value.get(RECORD_REF) !== tip.sha)
    return "published board or ownership changed or unavailable";
}
