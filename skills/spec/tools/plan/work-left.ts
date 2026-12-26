import type { WorkKind } from "../core/work-kind";
import type { PhaseMark, JoinedReads } from "../graph/nodes";
import type { PrDoc } from "./docs/pr-doc";
import { phaseStage, phaseWork, type PhaseStage } from "./phase-stage";
import type { PlanSource } from "./read-plans";

export type DisplaySource = JoinedReads & Partial<Pick<PlanSource, "joined" | "prs">>;
export type Stages = ReadonlyMap<string, PhaseStage>;

export function stagesOf(name: string, plans?: DisplaySource, observed?: readonly PrDoc[]): Stages {
  const plan = plans?.joined?.(name);
  if (!plan) return new Map();
  const docs = observed ?? plans?.prs?.(name);
  return new Map(plan.phases.filter(p => !p.retired).map(p => [p.id, phaseStage(p, docs)]));
}

const ORDER = ["code", "design", "setup", "check", "ask", undefined] as const;

export function workLabel(kind: WorkKind | "no code" | undefined) {
  return kind === "setup" ? "set up" : kind ?? "no code";
}

export function readyLabel(kind: WorkKind | "no code" | undefined) {
  return kind === "design" ? "design · interactive" : workLabel(kind);
}

export function workLeft(phases: readonly PhaseMark[], stages?: Stages): string {
  const counts = new Map<WorkKind | undefined, number>();
  let built = 0, merged = 0, live = 0, code = 0;
  for (const phase of phases) {
    if (phase.retired) continue;
    if (phase.incomplete) return "incomplete plan";
    const kind = phaseWork(phase);
    const stage = stages?.get(phase.id) ?? phaseStage(phase);
    if (kind === "code") code++;
    if (stage === "live") live++;
    if (stage === "merged") merged++;
    if (stage === "built") built++;
    if (stage === "doing" || stage === "todo") counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const left = ORDER.filter(kind => counts.has(kind)).map(kind => workLabel(kind) + " " + counts.get(kind));
  const parts = [
    code && code === live && "built and live",
    left.length && "left: " + left.join(", "),
    built && "awaiting merge " + built,
    merged && "awaiting release " + merged,
  ];
  return parts.filter(Boolean).join(" · ") || (phases.some(p => !p.retired) ? "done" : "—");
}
