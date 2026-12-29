import type { UnsentChange } from "../record/unsent";
import { changesToRead } from "../record/changes-here";
import { completionProblem, publication } from "./publication";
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
  const changes = changesToRead(git);
  const pending = observed ? { ok: true as const, value: observed } : changes?.waiting();
  if (!pending) return;
  if (!pending.ok) return pending.reason;
  const published = plans.published ?? plans;
  if (published.record.kind !== "read") return "current published board unavailable";
  const status = publication(pending.value, spec, published.record.view);
  if (status.kind !== "clear") return status.hold.text;
  if (!changes) return;
  const displaced = changes.displaced();
  if (!displaced.ok) return displaced.reason;
  return completionProblem(published.joined(spec) ?? plan, [], displaced.value)?.text;
}

export function phasePublicationProblem(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  if (!plan) return;
  const phase = plan.phases.find(p => p.id === id);
  if (!phase || phase.retired || phase.tasks.some(t => t.unpushed)) return "phase publication unverified";
}
