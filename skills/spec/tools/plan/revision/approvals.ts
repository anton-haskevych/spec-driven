import { describeRef, type Incoming } from "../../phases/review-refs";
import { approvalTask as isGate } from "../../core/gate";
import { prerequisiteRefs } from "../../core/phase-edges";
import { parseRef, phasesInRef } from "../../core/phase-ref";
import { aboutPhase } from "../../questions/question-doc";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";
import type { Plans } from "./transfer";

// A pending approval may follow its work into a release check, whole: with what comes after it, its question, the wait
// on the phase it left, and everyone who waited for it. Returns the phases that gave theirs up.
export function movedApprovals(before: Plans, after: Plans, spec: string, outside: (phase: string) => Incoming[]): Set<string> {
  const moved = new Set<string>();
  const plan = before.get(spec);
  const next = after.get(spec);
  for (const source of plan?.phases ?? []) {
    const rest = next?.phases.find(({ id }) => id === source.id);
    if (!plan || !next || !rest || rest.retired) continue;
    const left = source.tasks.filter((task) => !task.done && isGate(task) && !rest.tasks.some(({ id }) => id === task.id));
    const target = left[0] && next.phases.find((phase) => phase.tasks.some(({ id }) => id === left[0]?.id));
    if (!left.length) continue;
    if (!target || target.retired || !left.every(t => target.tasks.some(other => other.id === t.id)))
      throw Error("Keep pending approvals together or retire their phase with a successor");
    const problem = moveProblem(after, plan, source, rest, target, left) ?? questionProblem(plan, source) ?? consumerProblem(before, after, spec, source, target, outside(source.id));
    if (problem) throw Error(`Approval ${left[0]?.id} can't move to phase ${target.id}: ${problem}`);
    moved.add(source.id);
    if (!rest.tasks.some(isGate)) delete rest.gate;
  }
  return moved;
}

function moveProblem(after: Plans, plan: JoinedPlan, source: PhaseDoc, rest: PhaseDoc, target: PhaseDoc, left: readonly Task[]): string | undefined {
  if (source.gate && target.gate !== source.gate) return `it must stay an ${source.gate} approval`;
  if (source.tasks.some((task) => task.unpushed)) return `phase ${source.id} has work that isn't published`;
  if (source.code && (source.gate === "design" || target.work === "design")) {
    if (!rest.code || target.work !== "design" || source.gate === "outward") return "move a design approval into design and keep the implementation in code";
    const name = plan.spec.name;
    if (!rest.needs.some(ref => covers(name, ref, name, target.id))) return `phase ${rest.id} must wait for design phase ${target.id}`;
    if (reaches(after, name, target.id, name, rest.id)) return "design approval creates a cycle";
    if (source.tasks.some(t => !isGate(t) && !rest.tasks.some(other => other.id === t.id))) return "keep implementation in its original phase";
    return;
  }
  if (!prerequisiteRefs(target).some((ref) => covers(plan.spec.name, ref, plan.spec.name, source.id))) return `phase ${target.id} must wait for phase ${source.id}`;
  const open = source.tasks.filter((task) => !task.done);
  const following = open.slice(open.findIndex((task) => task.id === left[0]?.id)).map((task) => task.id);
  const order = target.tasks.filter((task) => following.includes(task.id)).map((task) => task.id);
  return order.join() === following.join() ? undefined : `${following.join(", ")} must move with it, in that order`;
}

// It could belong to either half once they are apart.
function questionProblem(plan: JoinedPlan, source: PhaseDoc): string | undefined {
  const about = aboutPhase(plan.spec.name, source.id);
  const open = plan.questions?.find((question) => !question.answer && question.about === about);
  return open || source.parks?.some((park) => !park.answer) ? `phase ${source.id} has an open question about the whole phase; answer it first` : undefined;
}

function consumerProblem(before: Plans, after: Plans, spec: string, source: PhaseDoc, target: PhaseDoc, outside: Incoming[]): string | undefined {
  const unseen = outside.find(ref => ref.location === "guide" || !before.has(ref.owner));
  if (unseen) return `${describeRef(unseen)} would no longer wait for it; revise that plan too`;
  for (const [name, plan] of before) {
    for (const phase of plan.phases) {
      if (phase.retired || (name === spec && phase.id === target.id) || !prerequisiteRefs(phase).some((ref) => covers(name, ref, spec, source.id))) continue;
      if (!reaches(after, name, phase.id, spec, target.id)) return `${name === spec ? "" : `${name} `}phase ${phase.id} waited for it and must wait for phase ${target.id}`;
    }
  }
  return undefined;
}

function reaches(plans: Plans, from: string, phase: string, spec: string, target: string, seen = new Set<string>()): boolean {
  if (from === spec && phase === target) return true;
  if (seen.has(`${from}#${phase}`)) return false;
  seen.add(`${from}#${phase}`);
  const refs = prerequisiteRefs(plans.get(from)?.phases.find(({ id }) => id === phase) ?? { needs: [] });
  return [...plans].some(([name, plan]) => plan.phases.some((next) => refs.some((ref) => covers(from, ref, name, next.id)) && reaches(plans, name, next.id, spec, target, seen)));
}

function covers(from: string, ref: string, spec: string, phase: string): boolean {
  if (!ref.includes("#")) return ref === spec || (from === spec && phasesInRef(ref, [phase]).length > 0);
  const { target, phases } = parseRef(ref);
  return target === spec && (!phases || phasesInRef(phases, [phase]).length > 0);
}
