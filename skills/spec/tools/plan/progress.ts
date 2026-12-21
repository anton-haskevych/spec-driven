import { specDocPath } from "./kinds";
import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { hasBoardBanner } from "./banner";
import { completePlan } from "./state-source";
import { RECORD_LAYOUT } from "../record/layout";
import { loadSettings } from "../playbook/settings";
import type { SpecFolder } from "../core/spec-folders";
import type { PlanSource } from "./read-plans";

export function planProblem(plans: PlanSource, specs: SpecFolder[], fileStatus?: string): string | undefined {
  const { record } = plans;
  if (record.kind === "newer") return `unsupported board layout ${record.layout}`;
  if (record.kind === "none" && record.problem) return record.problem;
  for (const { name, dir } of specs) {
    if (record.kind === "read" && record.view.version(specDocPath(name))) {
      const plan = plans.joined(name);
      if (plan && plan.spec.layout > RECORD_LAYOUT) return `unsupported board layout ${plan.spec.layout} for ${name}`;
      if (!plan || !completePlan(plan, name)) {
        return `unreadable board plan for ${name}`;
      }
    } else if ((!fileStatus || name === fileStatus) && hasBoardBanner(readTextIfExists(join(dir, "progress.md")) ?? "")) {
      return `board snapshot unavailable for ${name}. Its file plan is frozen.`;
    }
  }
  return undefined;
}

export function planWarnings(projectDir: string, { record, pending }: PlanSource): string[] {
  const warnings: string[] = [];
  if (record.kind === "none" && loadSettings(projectDir).board.record) warnings.push("No board snapshot available. Showing file-backed data only.");
  if (record.kind === "read" && !record.live) warnings.push(`Board: cached${record.offline ? " (origin unreachable)" : ""}.`);
  if (pending) warnings.push(`Board: ${pending} pending change(s) not shared yet.`);
  return warnings;
}
