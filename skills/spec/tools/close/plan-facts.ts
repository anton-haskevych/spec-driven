import { prClaimGroup } from "../claims/pr-claim";
import { phaseInFlightFile } from "../core/in-flight";
import type { SpecState } from "../core/spec-state";
import type { PrDoc } from "../plan/docs/pr-doc";
import { phasesToShip } from "../plan/delivery-history";
import { phaseDocDone, type JoinedPlan } from "../plan/state-source";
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

const NOT_STARTED = [undefined, "prep", "draft", "in-progress"];

// `done` only when nothing finished waits for a PR, because a crew drops a finished spec. Every other status is a person's.
// A plan in files can't say that a PR was merged, so nobody asks this for one.
export function statusDue({ spec, phases: all }: JoinedPlan, prs: readonly PrDoc[] | undefined, allowed: readonly string[]): RemoteFacts["statusDue"] {
  const phases = all.filter(({ retired }) => !retired), isStarted = phases.some(({ tasks }) => tasks.some(({ done }) => done));
  const isAllowed = (status: string) => !allowed.length || allowed.includes(status);
  if (!isStarted || !(NOT_STARTED.includes(spec.status) || spec.status === "active")) return undefined;
  const isDone = phases.every(phaseDocDone) && phasesToShip(phases.filter(({ code }) => code), { phases }, prs).length === 0;
  if (isDone && isAllowed("done")) return "done";
  return spec.status !== "active" && isAllowed("active") ? "active" : undefined;
}
