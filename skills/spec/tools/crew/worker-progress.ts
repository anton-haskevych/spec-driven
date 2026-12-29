import type { UnsentChange } from "../record/unsent";
import { pendingBoardChange, pendingFor } from "../close/board";
import { type Git } from "../core/git";
import { sourceProblem, type PlanSource } from "../plan/read-plans";
import { aboutOf } from "../questions/question-doc";

export function phaseProgress(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  const phase = plan?.phases.find(p => p.id === id);
  if (!phase || phase.retired) return;
  const questions = plan?.questions?.filter(q => aboutOf(q.about)?.phase === id) ?? [];
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([phase, questions]), "hex");
}

export function unpublishedPlan(plans: PlanSource, git: Git, cwd: string, spec: string, observed?: readonly UnsentChange[]) {
  const problem = sourceProblem(cwd, plans, spec);
  if (problem) return problem;
  const plan = plans.joined(spec);
  if (!plan) return;
  if (plans.record.kind !== "read" || !plans.record.live) return "current published board unavailable";
  const pending = observed ? pendingFor(observed, spec, plans.record.view) : pendingBoardChange(git, spec, plans.record.view);
  if (!pending.ok) return pending.reason;
  // A tick that waits for the release must not stop the continuation that ends it.
  if (pending.value && pending.value.state !== "waits") return "unpublished board change #" + pending.value.n;
}

export function phasePublicationProblem(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  if (!plan) return;
  const phase = plan.phases.find(p => p.id === id);
  if (!phase || phase.retired || phase.tasks.some(t => t.unpushed)) return "phase publication unverified";
}
