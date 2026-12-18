import { CLAIM_REFS } from "../claims/remote-payload";
import { readClaimDocuments } from "../claims/read-documents";
import type { HeldClaim } from "../claims/rules";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { sectionLines } from "../core/markdown-sections";
import { openPark } from "../core/park";
import { NETWORK } from "../core/remote-push";
import type { SpecState } from "../core/spec-state";
import { DEFAULT_PR_GROUP } from "../plan/docs/pr-doc";
import { specPlanProblems } from "../plan/docs/spec-plan";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { HOLD_LABEL } from "../pr/actions/hold";
import type { PrRow } from "../pr/checks/rollup";
import { specLayout } from "../pr/groups";
import { RECORD_REF } from "../record/layout";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { CrewDeps } from "./deps";
import { unpublishedPlan } from "./worker-progress";

interface Evidence {
  plans?: PlanSource;
  prs?: readonly PrRow[];
  claims: readonly HeldClaim[];
  states: ReadonlyMap<string, SpecState>;
  questions?: readonly { spec: string; answer?: unknown }[];
}

function deliveryProblem(state: SpecState, plans: PlanSource, rows: readonly PrRow[]) {
  const spec = state.spec.name;
  const plan = plans.joined(spec);
  const layout = specLayout(state, plan?.spec.specBranch);
  const expected = new Map([...layout.groups].filter(([, group]) => group.base.kind === "default")
    .map(([key, group]) => [key, group.branch]));
  if (layout.finalPr?.phases.length) expected.set(DEFAULT_PR_GROUP, layout.finalPr.head);
  for (const [group, branch] of expected) {
    const doc = plans.prs(spec)?.find(p => p.group === group && p.branch === branch);
    if (doc?.state === "merged") continue;
    const row = rows.find(p => p.branch === branch && p.number === doc?.number);
    if (plan?.spec.ship !== "auto" && row?.state === "OPEN" && !row.draft && row.headRefOid && row.headRefOid === doc?.headRefOid
      && row.labels?.includes(HOLD_LABEL) && row.checks?.verdict.kind === "green") continue;
    return "PR delivery unverified for " + branch;
  }
}

// The board display tolerates offline reads and hides unreadable phases. Neither is completion evidence.
export function completionProblem(spec: string, text: string, world: Evidence, root: string, deps: CrewDeps) {
  const { states, claims } = world;
  const plans = world.plans?.published ?? world.plans;
  const state = states.get(spec);
  if (!state?.phases.length || state.phases.some(p => !p.done || p.pendingPush)) return "unfinished phase";
  if (["Closing worker", "Continue phase"].some(key => sectionLines(text, key).length)
    || claims.some(h => h.claim.spec === spec)) return "outstanding assignment";
  if (world.questions?.some(q => q.spec === spec && !q.answer) || state.inFlight?.some(n => openPark(n.text)))
    return "unanswered question";
  if (!plans) return "published plan unavailable";
  const git = gitAt(root, deps.runner);
  const problem = unpublishedPlan(plans, git, root, spec);
  if (problem) return problem;
  const plan = plans.joined(spec);
  if (!plan) return "published plan unavailable";
  const invalid = specPlanProblems(plan.spec, plan.phases)[0];
  if (invalid) return invalid;
  if (plan.questions?.some(q => !q.answer) || plan.phases.some(p => p.parks?.some(q => !q.answer))) return "unanswered question";
  if (plan.phases.some(p => p.tasks.some(t => t.unpushed) || (!p.retired && !phaseDocDone(p)))) return "unfinished publication";
  const delivery = deliveryProblem(state, plans, world.prs ?? []);
  if (delivery) return delivery;
  if (!deps.machine?.automatic) return;
  const common = gitCommonDir(git);
  if (!common.ok) return common.reason;
  const local = readClaimDocuments(stateDirIn(common.value, "claims"), CLAUDE_CODE_SOURCE);
  if (!local.ok || local.value.some(r => r.claim.spec === spec)) return "local ownership unresolved";
  const tip = plans.record.kind === "read" && plans.record.view.tip;
  const remote = git.out(["ls-remote", "--refs", "origin", RECORD_REF, CLAIM_REFS + "/" + spec + "/*"], NETWORK);
  if (!tip || tip.kind !== "at" || !remote.ok || remote.value !== tip.sha + "\t" + RECORD_REF)
    return "published board or ownership changed or unavailable";
}
