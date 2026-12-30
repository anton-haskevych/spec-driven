import { phaseWork } from "../core/work-kind";
import { firstSentence } from "../core/phase-entry";
import type { PhaseState, SpecState } from "../core/spec-state";
import { phaseStage } from "../plan/phase-stage";
import { workLabel, workLeft, type Stages } from "../plan/work-left";
import { truncate } from "./text";

const DELIVERS_LIMIT = 80;
const WORK_LIMIT = 100;
const HEADER = "| Phase | Status | Delivers | Work |\n|-------|--------|----------|------|";

export interface StatusEvidence {
  stages?: Stages;
  reasons?: ReadonlyMap<string, string>;
}

export function phaseStatuses(phases: readonly PhaseState[], evidence: StatusEvidence = {}): string[] {
  let activeClaimed = false;
  return phases.map((phase) => {
    const stage = evidence.stages?.get(phase.id) ?? phaseStage(phase);
    if (stage === "live") return "✅ live";
    if (stage === "done") return "✅ done";
    if (stage === "built") return "🔵 built · awaiting merge";
    if (stage === "merged") return "🟣 merged · " + (evidence.reasons?.get(phase.id) || "awaiting release");
    if (!phase.summary) return "⬜ MISSING";
    const { checked, unchecked } = phase.summary.deliverables;
    if (checked > 0) {
      activeClaimed = true;
      return `🟡 WIP (${checked}/${checked + unchecked})`;
    }
    if (activeClaimed) return "⬜ pending";
    activeClaimed = true;
    return "🟢 active";
  });
}

export function renderStatusTable(state: SpecState, evidence: StatusEvidence = {}): string {
  const title = `# ${state.spec.name} — Status`;
  if (state.phases.length === 0) return `${title}\n\n${HEADER}\n| — | — | No phases planned yet. | — |`;

  const statuses = phaseStatuses(state.phases, evidence);
  const rows = state.phases.map((phase, index) => renderRow(phase, statuses[index] ?? ""));
  return `${title}\n\n${HEADER}\n${rows.join("\n")}\n\n${state.spec.name} · ${workLeft(state.phases, evidence.stages)}`;
}

function renderRow(phase: PhaseState, phaseStatus: string): string {
  const kind = phaseWork(phase);
  const label = `${phase.id} — ${phase.name}${kind === "code" ? "" : " · " + workLabel(kind)}`;
  const status = !phase.done && phase.schedule.due ? `${phaseStatus} · due ${phase.schedule.due}` : phaseStatus;
  if (!phase.summary) return row([label, status, `${phase.pointer} not found.`, "N/A"]);
  const outcome = phase.summary.outcome && firstSentence(phase.summary.outcome);
  const delivers = truncate(outcome || phase.summary.goal || phase.name, DELIVERS_LIMIT);
  const work = phase.summary.work ? truncate(phase.summary.work, WORK_LIMIT) : "N/A";
  return row([label, status, delivers, work]);
}

function row(cells: string[]): string {
  return `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
}
