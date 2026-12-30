import { isDeepStrictEqual } from "node:util";
import { prerequisiteRefs } from "../core/phase-edges";
import { normalizedRef, parseRef } from "../core/phase-ref";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import { requirements } from "../ready/refs";
import { nodesFromSpecs } from "../graph/nodes";
import { documentsAt } from "../mainline/main-documents";
import { previousDelivery } from "../plan/previous-delivery";
import { sourceProblem, type PlanSource } from "../plan/read-plans";
import { startOf } from "../plan/release-request";
import { loadSettings } from "../playbook/settings";
import { assignedPlace, specLayout } from "../pr/groups";
import { pinDefault } from "../publish/snapshot";
import { boardGraph } from "../ready/board-graph";
import { readySet } from "../ready/ready-set";
import { whyNoWorker } from "../ready/who-runs";
import { checkoutProblem } from "./required-code";
import { mayStart } from "./rules/release-hold";
import { boardSpecOffered } from "./scope";
import { startApproval } from "./start-approval";
import { startFacts, type StartFacts } from "./start-evidence";

interface Start {
  spec: string;
  phase: string;
  branch?: string;
  person: string;
  selected?: StartFacts;
  progress?: string;
  local?: true;
  head?: string;
}

function publishedBoard(root: string, runner: Runner, plans: PlanSource, work: Start) {
  const { spec, phase } = work;
  const plan = plans.joined(spec);
  const target = plan?.phases.find(p => p.id === phase);
  if (plans.record.kind === "read" && target) {
    const refs = prerequisiteRefs(target).map(raw => parseRef(normalizedRef(raw)));
    const names = refs.every(ref => ref.phases) ? [...new Set([spec, ...refs.map(ref => ref.target)])] : undefined;
    const graph = boardGraph(plans.record.view, names);
    const state = graph.neighbors(spec)?.state;
    const consumer = state?.phases.find(p => p.id === phase);
    if (state && consumer && requirements(state, consumer, graph.nodes).every(r => r.resolution.kind === "ok"))
      return { nodes: graph.nodes, state };
  }
  const main = defaultBranch(root, runner);
  if (!main) return;
  const git = gitAt(root, runner), tip = pinDefault(git, main);
  if (!tip.ok) return;
  const docs = documentsAt(git, tip.value, { names: new Set(), joined: () => plans.isJoined });
  if (!docs.ok) return;
  const nodes = nodesFromSpecs(docs.value.specs(), plans);
  const folder = nodes.get(spec)?.spec;
  if (folder) return { nodes, state: plans.state(folder) };
}

export function verifyStart(root: string, runner: Runner, plans: PlanSource, work: Start): string | undefined {
  const { spec, phase, branch, selected, person } = work;
  if (plans.record.kind === "read" ? !plans.record.live && !work.local : !work.local || plans.record.kind !== "none") return "cannot verify the published board";
  const board = publishedBoard(root, runner, plans, work);
  const node = board?.nodes.get(spec);
  if (node?.meta.stale) return "the plan needs review";
  if (!board || !node || !boardSpecOffered(node, person)) return "the assigned owner or plan changed";
  const { nodes, state } = board;
  const target = state.phases.find(p => p.id === phase);
  // Whoever began it by itself was asked before.
  if (!target || target.deployed || whyNoWorker(spec, target, { place: "here", by: "named" })) return "the target phase changed";
  if (!branch || assignedPlace(specLayout(state, node.specBranch), phase)?.branch !== branch) return "the target phase or branch changed";
  const plan = plans.joined(spec);
  const allowed = mayStart(plan?.spec.release, { ...startOf(plan, phase), claim: "new" });
  if (allowed !== "yes") return allowed.reason;
  const git = gitAt(root, runner);
  if (previousDelivery(git, plans, spec).gap?.phases.has(phase)) return "the next shared branch is unverified";
  const current = startFacts({ nodes, states: new Map([[spec, state]]), plans }, work);
  if (!current || (selected && !isDeepStrictEqual(current, selected)) || (work.progress && work.progress !== current.progress))
    return "the selected work or its prerequisites changed";
  const wait = readySet(state, nodes).waiting.find(w => w.phase.id === phase);
  if (wait) return wait.reasons.join(", ");
  const approval = startApproval(plan, target, kind => loadSettings(root, runner).crew.selfApprove.includes(kind));
  if (approval) return approval;
  for (const name of new Set([spec, ...current.producers.map(p => p.spec)])) {
    const unreadable = sourceProblem(root, plans, name);
    if (unreadable) return unreadable;
  }
  if (work.local) return checkoutProblem(git, branch, current, work.head);
}
