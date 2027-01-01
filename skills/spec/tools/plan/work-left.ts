import { phaseWork, type WorkKind } from "../core/work-kind";
import type { PhaseMark, JoinedReads } from "../graph/nodes";
import type { PrDoc } from "./docs/pr-doc";
import { phaseStage, type PhaseStage } from "./phase-stage";
import type { PlanSource } from "./read-plans";

export type DisplaySource = JoinedReads & Partial<Pick<PlanSource, "joined" | "specPrs">>;
export type Stages = ReadonlyMap<string, PhaseStage>;

export function stagesOf(name: string, plans?: DisplaySource, observed?: readonly PrDoc[]): Stages {
  const plan = plans?.joined?.(name);
  if (!plan) return new Map();
  const prs = plans?.specPrs?.(name, observed);
  return new Map(plan.phases.filter(p => !p.retired).map(p => [p.id, phaseStage(p, prs)]));
}

const KINDS = ["code", "design", "setup", "check", "ask", undefined] as const;
const WAITS = { built: "awaiting merge", merged: "awaiting release" };
const ORDER = [...KINDS.map(workLabel), WAITS.built, WAITS.merged];

export function remainingLabel(stage: PhaseStage, kind: WorkKind | undefined) {
  return stage === "merged" || stage === "built" ? WAITS[stage] : workLabel(kind);
}

export function workOrder(label: string) {
  return ORDER.indexOf(label);
}

export function workLabel(kind: WorkKind | "no code" | undefined) {
  return kind === "setup" ? "set up" : kind ?? "no code";
}

export function readyLabel(kind: WorkKind | "no code" | undefined) {
  return kind === "design" ? "design · interactive" : workLabel(kind);
}

export function workLeft(phases: readonly PhaseMark[], stages?: Stages): string {
  const counts = new Map<string, number>();
  let live = 0, code = 0;
  for (const phase of phases) {
    if (phase.retired) continue;
    if (phase.incomplete) return "incomplete plan";
    const kind = phaseWork(phase);
    const stage = stages?.get(phase.id) ?? phaseStage(phase);
    if (kind === "code") code++;
    if (stage === "live") live++;
    if (stage === "live" || stage === "done") continue;
    const label = remainingLabel(stage, kind);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const counted = (labels: string[]) => labels.filter(label => counts.has(label)).map(label => label + " " + counts.get(label));
  const left = counted(KINDS.map(workLabel));
  const parts = [
    code && code === live && "built and live",
    left.length && "left: " + left.join(", "),
    ...counted(Object.values(WAITS)),
  ];
  return parts.filter(Boolean).join(" · ") || (phases.some(p => !p.retired) ? "done" : "—");
}
