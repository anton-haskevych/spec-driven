import { join } from "node:path";
import { parseFrontmatter } from "../core/frontmatter";
import { entryTasks } from "../plan/entry-tasks";
import { GATE_KINDS, isGateKind } from "../core/gate";
import type { PhaseState, SpecState } from "../core/spec-state";
import { error, warning, type Issue } from "./issue";
import type { SpecFolder } from "../core/spec-folders";

export function phaseGateIssues(state: SpecState<SpecFolder>, onlyPointer?: string): Issue[] {
  return state.phases
    .filter((phase) => !onlyPointer || phase.pointer === onlyPointer)
    .flatMap((phase) => checkPhase(join(state.spec.dir, phase.pointer), phase));
}

function checkPhase(file: string, phase: PhaseState): Issue[] {
  const parsed = parseFrontmatter(phase.entry ?? "");
  const raw = phase.gate ?? (parsed.kind === "ok" ? parsed.data.gate : undefined);
  if (raw !== undefined && !isGateKind(raw)) return [error(file, `gate must be ${GATE_KINDS.join(" or ")}, not "${String(raw)}"`)];
  if (!raw && phase.work !== "code") return [];

  const tasks = phase.liveTasks?.lines?.join("\n") ?? phase.entry ?? "";
  const hasGateItem = entryTasks(tasks).some(task => task.gate);
  if (phase.work === "code" && (raw || hasGateItem)) {
    return [warning(file, `Phase ${phase.id} is code. Keep Gate: approvals in design or setup and preserve the question and waits.`)];
  }
  if (!raw || hasGateItem) return [];
  return [warning(file, `gate: ${raw}, but no deliverable starts "Gate:"; add one saying who approves (e.g. - [ ] Gate: design agreed with Anton)`)];
}
