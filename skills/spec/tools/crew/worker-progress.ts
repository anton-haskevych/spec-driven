import { claimRef } from "../claims/remote-payload";
import { pendingBoardChange } from "../close/board";
import { checkoutPaths, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { sourceProblem, type PlanSource } from "../plan/read-plans";
import { aboutOf } from "../questions/question-doc";
import type { Agent } from "../sessions/agents";
import { canDispatch } from "./ordinary-capacity";
import type { WorkerReservation } from "./worker-ownership";

export function phaseProgress(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  const phase = plan?.phases.find(p => p.id === id);
  if (!phase || phase.retired) return;
  const questions = plan?.questions?.filter(q => aboutOf(q.about)?.phase === id) ?? [];
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([phase, questions]), "hex");
}

export function unpublishedPlan(plans: PlanSource, git: Git, cwd: string, spec: string) {
  const problem = sourceProblem(cwd, plans, spec);
  if (problem) return problem;
  const plan = plans.joined(spec);
  if (!plan) return;
  if (plans.record.kind !== "read" || !plans.record.live) return "current published board unavailable";
  const pending = pendingBoardChange(git, spec, plans.record.view);
  if (!pending.ok) return pending.reason;
  if (pending.value) return "unpublished board change #" + pending.value.n;
}

export function publicationProblem(plans: PlanSource, git: Git, r: Pick<WorkerReservation, "cwd" | "target">) {
  const { spec, id } = r.target;
  return unpublishedPlan(plans, git, r.cwd, spec) ?? phasePublicationProblem(plans, spec, id);
}

export function phasePublicationProblem(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  if (!plan) return;
  const phase = plan.phases.find(p => p.id === id);
  if (!phase || phase.retired || phase.tasks.some(t => t.unpushed)) return "phase publication unverified";
}

function unchanged(git: Git, r: WorkerReservation, plans: PlanSource) {
  const { spec, id } = r.target;
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok || !r.checkout || head.value !== r.checkout.head) return "checkout HEAD changed";
  const branch = "refs/heads/" + r.checkout.branch;
  const remote = git.out(["ls-remote", "origin", branch], NETWORK);
  if (!remote.ok || (remote.value && remote.value !== head.value + "\t" + branch)) return "remote lane changed or unavailable";
  const local = git.out(["rev-list", "--no-merges", "HEAD", "--not", "--remotes=origin"]);
  if (!local.ok || local.value) return "unpublished commits in checkout";
  if (r.checkout.progress) {
    if (r.checkout.progress !== phaseProgress(plans, spec, id)) return "phase progress changed";
    return;
  }
  const plan = plans.joined(spec);
  const phase = plan?.phases.find(p => p.id === id);
  if (!phase?.tasks.length || phase.handoff || phase.tasks.some(t => t.done || t.evidence)
    || plan?.questions?.some(q => aboutOf(q.about)?.phase === id)) return "original progress unverified";
}

export function checkoutProblem(git: Git, r: WorkerReservation, agent: Agent) {
  const paths = checkoutPaths(git);
  if (paths?.top !== r.cwd || paths.common !== r.repository) return "worker checkout changed";
  const branch = git.out(["branch", "--show-current"]);
  if (!branch.ok || (r.checkout && r.checkout.branch !== branch.value)) return "worker branch changed";
  if (!agent.preClaimRefusal && r.checkout && git.run(["merge-base", "--is-ancestor", r.checkout.head, "HEAD"]).code !== 0)
    return "worker checkout history changed";
}

export function recoveryProblem(git: Git, r: WorkerReservation, plans: PlanSource, agent: Agent) {
  if (!canDispatch(r.repository, r.target, r.cwd)) return "local claim still present or unreadable";
  const ref = claimRef(r.target.spec, r.target.id);
  const remote = git.out(["ls-remote", "origin", ref], NETWORK);
  if (!remote.ok || remote.value) return "remote claim still present or unreadable";
  const problem = publicationProblem(plans, git, r);
  if (problem) return problem;
  if (agent.preClaimRefusal) return unchanged(git, r, plans);
}
