import { holdsSpecOpen, requiredChecks } from "../core/spec-completion";
import { prClaimGroup } from "../claims/pr-claim";
import { phaseInFlightFile } from "../core/in-flight";
import type { SpecState } from "../core/spec-state";
import { tracksReleases } from "../plan/live-candidates";
import { completePlan, joinedPhaseMarks, type JoinedPlan } from "../plan/state-source";
import { openQuestionOn } from "../questions/on-phase";
import type { RemoteFacts, WorkedPhase } from "./facts";

// What a plan says about the work of one session.

export interface SessionClaims {
  held: { spec: string; phase: string }[];
  // What it gave back, of any spec.
  released: { spec: string; phase: string }[];
}

export function workedPhases(spec: string, state: SpecState, plan: JoinedPlan | undefined, { held, released }: SessionClaims): WorkedPhase[] {
  const idsOf = (claims: SessionClaims["held"]) => claims.filter((claim) => claim.spec === spec).map(({ phase }) => phase);
  const mine = new Set(idsOf(held));
  return [...new Set([...mine, ...idsOf(released)])].map((id) => {
    const phase = state.phases.find((each) => each.id === id);
    const { checked, unchecked } = phase?.summary?.deliverables ?? { checked: 0, unchecked: 0 };
    const note = state.inFlight?.find(({ file }) => file === phaseInFlightFile(id));
    return {
      id, isHeld: mine.has(id), isPr: prClaimGroup(id) !== undefined,
      isDone: (phase?.done === true || phase?.pendingPush === true) && !(plan && openQuestionOn(plan, id)),
      tasks: { done: checked, total: checked + unchecked },
      // A question alone makes an entry too.
      hasNote: note !== undefined && note.record?.base !== "none",
    };
  });
}

export function statusDue(plan: JoinedPlan, allowed: readonly string[], checks?: ReadonlySet<string>): RemoteFacts["statusDue"] {
  const { spec } = plan;
  if (!completePlan(plan, spec.name) || !tracksReleases(plan)) return undefined;
  const phases = plan.phases.filter(({ retired }) => !retired);
  if (!phases.some(({ tasks }) => tasks.some(({ done }) => done))) return undefined;
  const isAllowed = (status: string) => !allowed.length || allowed.includes(status);
  const marks = joinedPhaseMarks(plan);
  const required = checks ?? requiredChecks(new Map([[spec.name, marks]])).get(spec.name);
  if (!marks.some(p => p.unfinished && holdsSpecOpen({ ...p, required: required?.has(p.id) })) && isAllowed("done")) return "done";
  return spec.status !== "active" && isAllowed("active") ? "active" : undefined;
}
