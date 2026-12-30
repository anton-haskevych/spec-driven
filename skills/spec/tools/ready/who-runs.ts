import { phaseWork, type WorkKind } from "../core/work-kind";
import type { PhaseState } from "../core/spec-state";
import { waitsForRelease } from "../plan/docs/release-checks";

// Whether a crew worker does this kind of work: by itself, only when somebody names the phase, or never.
type Answer = "itself" | "named" | "never";
export type WorkerPlace = "here" | "cloud";
// Going on after a break counts as named, because nobody else could have begun it.
export type StartedBy = "itself" | "named";

type Row = Record<WorkerPlace, Answer>;

// Setup often needs accounts that only this computer has.
const WHO_RUNS: Record<WorkKind, Row> = {
  code: { here: "itself", cloud: "itself" },
  setup: { here: "itself", cloud: "named" },
  check: { here: "itself", cloud: "itself" },
  design: { here: "never", cloud: "never" },
  ask: { here: "never", cloud: "never" },
};
const NO_KIND: Row = { here: "never", cloud: "never" };

export const OFF_CLOUD = "its file says cloud: false";

export interface Refusal { why: string; next?: string }

type Asked = Pick<PhaseState, "id" | "work" | "code" | "cloud" | "edges">;

interface Start {
  place: WorkerPlace;
  by: StartedBy;
  // What stands before a command that changes the plan, such as `crew direct --spec tags `.
  direct?: string;
}

// Why no crew worker does this phase there. Undefined: one does.
export function whyNoWorker(spec: string, phase: Asked, { place, by, direct = "" }: Start): Refusal | undefined {
  const kind = phaseWork(phase), launch = `crew launch execute ${spec} ${phase.id}${place === "cloud" ? " --cloud" : ""}`;
  if (place === "cloud" && phase.cloud === false) return { why: OFF_CLOUD };
  const answer = answerFor(phase)[place];
  if (answer === "itself" || (answer === "named" && by === "named")) return undefined;
  switch (kind) {
    case undefined: return { why: "its kind is missing, so nobody knows who can do it", next: `read the phase, then ${direct}phase set ${spec} ${phase.id} --work <setup|check|ask>. Use ask if a person has to do it` };
    case "ask": return { why: "it is an ask, which a person answers", next: "put it to the user in Needs you" };
    case "design": return { why: "it is design work, which needs a conversation", next: "tell the user it is ready" };
    case "code": case "setup": case "check": return waitsForRelease(phase.edges) ? { why: "it looks at what a release brings, so it starts only when somebody names it", next: launch }
      : { why: `it is ${kind}, which goes to the cloud only when somebody names it`, next: launch };
  }
}

// Somebody decides that a release is what should be looked at. Code goes on by itself once the merge is there.
function answerFor(phase: Asked): Row {
  const kind = phaseWork(phase), row = kind ? WHO_RUNS[kind] : NO_KIND;
  if (kind === "code" || !waitsForRelease(phase.edges)) return row;
  const onlyNamed = (answer: Answer) => answer === "itself" ? "named" : answer;
  return { here: onlyNamed(row.here), cloud: onlyNamed(row.cloud) };
}

export const startsByItself = (spec: string, phase: Asked): boolean => whyNoWorker(spec, phase, { place: "here", by: "itself" }) === undefined;

export const refusalText = ({ why, next }: Refusal): string => next ? `${why}. Next: ${next}` : why;
