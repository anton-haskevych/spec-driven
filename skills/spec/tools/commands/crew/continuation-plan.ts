import type { Git } from "../../core/git";
import { isOffered } from "../../core/people";
import type { CrewDeps } from "../../crew/deps";
import { completionProblem, publication, type PublicationHold } from "../../crew/publication";
import { hasFinishedStatus } from "../../graph/nodes";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import type { PrDoc } from "../../plan/docs/pr-doc";
import { readPlansNow, sourceProblem } from "../../plan/read-plans";
import type { JoinedPlan } from "../../plan/state-source";
import type { ChangesHere } from "../../record/changes-here";
import type { UnsentChange } from "../../record/unsent";
import type { ReleasingCrew } from "./releasing-crew";

export interface Continuation {
  root: string;
  spec: string;
  crew: ReleasingCrew;
  deps: CrewDeps;
  git: Git;
  changes: ChangesHere;
  expected: UnsentChange[];
  exempt: Set<string>;
}

export interface Snapshot {
  kind: "ready";
  plan: JoinedPlan;
  last: PrDoc;
  docs: PrDoc[];
  tip: string;
}

export type Held = { kind: "held"; action: PublicationHold["action"] | "stop" | "verify"; text: string };
export const held = (text: string, action: Held["action"] = "inspect"): Held => ({ kind: "held", text, action });

export function eligibility(plan: JoinedPlan, crew: ReleasingCrew): string | undefined {
  return crew.stopped() ?? planHold(plan, crew.runner);
}

export function planHold({ spec }: JoinedPlan, runner: string): string | undefined {
  if (spec.status === "paused") return spec.name + " is paused";
  if (hasFinishedStatus(spec)) return spec.name + " is finished";
  if (spec.stale) return spec.name + " has a stale plan: " + spec.stale;
  if (!isOffered(spec.owner, runner)) return spec.name + " belongs to " + spec.owner + ". Their crew continues it";
}

const unavailable = (why: string) => held("Board unavailable: " + why + ". Check record status and recheck when origin answers.", "read");

export function currentPlan(run: Continuation): Snapshot | Held {
  const { root, spec, deps, crew, changes } = run;
  const waiting = changes.waiting();
  if (!waiting.ok) return unavailable(waiting.reason);
  const seen = readPlansNow(root, deps, deps.now());
  const plans = seen.published ?? seen;
  const { record } = plans;
  const problem = sourceProblem(root, plans, spec);
  if (problem) return unavailable(problem);
  if (record.kind !== "read" || record.view.tip.kind !== "at") return unavailable("missing published plan for " + spec);
  if (!record.live) return unavailable(record.offline ?? "no live snapshot");
  const plan = plans.joined(spec);
  const docs = plans.prs(spec);
  const last = docs?.find(doc => doc.group === DEFAULT_PR_GROUP);
  if (!plan || !docs || !last) return unavailable("missing plan or integration PR for " + spec);
  const stopped = eligibility(plan, crew);
  if (stopped) return held("crew continue: " + stopped, "stop");
  const queued = new Map(waiting.value.map(row => [row.marker, row]));
  for (const row of record.unsent ?? []) queued.set(row.marker, row);
  const rows = [...queued.values()].filter(row => plan.spec.release || !run.exempt.has(row.marker));
  const pending = publication(rows, spec, record.view);
  if (pending.kind === "pending") {
    if (!run.expected.length) run.expected = pending.changes;
    return { kind: "held", ...pending.hold };
  }
  if (pending.kind === "blocked") return { kind: "held", ...pending.hold };
  if (plan.spec.release) run.exempt = pending.exempt;
  const displaced = changes.displaced();
  if (!displaced.ok) return unavailable(displaced.reason);
  const conflict = completionProblem(plan, run.expected.filter(row => !pending.exempt.has(row.marker)), displaced.value);
  if (conflict) return { kind: "held", ...conflict };
  return { kind: "ready", plan, last, docs, tip: record.view.tip.sha };
}

export async function afterSender(run: Continuation) {
  const now = currentPlan(run);
  if (now.kind !== "held" || now.action !== "wait") return now;
  const markers = new Set(run.expected.map(row => row.marker));
  await run.changes.letLeave(row => markers.has(row.marker));
  return currentPlan(run);
}
