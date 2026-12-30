import type { Runner } from "../core/run";
import { specDocPath } from "./kinds";
import { hasBoardBanner } from "./banner";
import { completePlan } from "./state-source";
import { supportsSpecLayout } from "../record/layout";
import { loadSettings } from "../playbook/settings";
import { docsOf, type AnySpec } from "../core/spec-docs";
import type { PlanSource } from "./read-plans";
import { isGoodToShow } from "../record/read";

export function planProblem(plans: PlanSource, specs: readonly AnySpec[]): string | undefined {
  const { record } = plans;
  if (record.kind === "newer") return `unsupported board layout ${record.layout}`;
  if (record.kind === "none" && record.problem) return record.problem;
  for (const spec of specs) {
    const { name } = spec;
    if (record.kind === "read" && record.view.version(specDocPath(name))) {
      const plan = plans.joined(name);
      if (plan && !supportsSpecLayout(plan.spec.layout)) return `unsupported board layout ${plan.spec.layout} for ${name}`;
      if (!plan || !completePlan(plan, name)) {
        return `unreadable board plan for ${name}`;
      }
    } else if (hasBoardBanner(docsOf(spec).read("progress.md") ?? "")) {
      return `board snapshot unavailable for ${name}. Its file plan is frozen.`;
    }
  }
  return undefined;
}

export function planWarnings(projectDir: string, { record, pending }: PlanSource, runner?: Runner): string[] {
  const warnings: string[] = [];
  if (record.kind === "none" && loadSettings(projectDir, runner).board.record) warnings.push("No board snapshot available. Board coverage unknown. Showing file-backed data only.");
  if (record.kind === "read" && !isGoodToShow(record)) warnings.push(`Board: cached${record.offline ? " (origin unreachable)" : ""}.`);
  if (pending) warnings.push(`Board: ${pending} change(s) not sent yet.`);
  return warnings;
}
