import { join } from "node:path";
import { diskReader } from "../core/spec-docs";
import type { SpecFolder } from "../core/spec-folders";
import { tasksInFiles } from "../plan/entry-tasks";
import { planWriteProblem, type PlanSource } from "../plan/read-plans";
import { named, readRequested, uncovered } from "../plan/requested";
import { fileHistory } from "../plan/revision/history";
import { error, warning, type Issue } from "./issue";

// Whether each result that the guide says was asked for has a task. A gap only warns: whoever declares one adds its task next.
export function requestedIssues(projectDir: string, spec: SpecFolder, guide: string, plans: PlanSource): Issue[] {
  const file = join(spec.dir, "CLAUDE.md"), { requests, problems } = readRequested(guide);
  const unclear = problems.map((problem) => error(file, problem));
  if (!Object.keys(requests).length) return unclear;
  const plan = plans.joined(spec.name), { phases } = plan ?? plans.state(spec);
  const unread = planWriteProblem(projectDir, plans, spec.name) ?? unwritten(plan ? [] : plans.state(spec).phases);
  if (unread) return [...unclear, warning(file, `can't tell whether the requested deliverables have tasks: ${unread}`)];
  // Nothing is planned yet.
  if (!phases.length) return unclear;
  const retired = plan ? [] : fileHistory(diskReader(spec.dir))?.phases.filter((phase) => phase.retired) ?? [];
  const missing = uncovered(requests, plan?.phases ?? [...tasksInFiles(plans.state(spec)), ...retired]);
  return missing.length ? [...unclear, warning(file, `no task delivers ${named(requests, missing)}. Put the label on the task that does, or record what became of the request`)] : unclear;
}

const unwritten = (phases: readonly { pointer: string; entry?: string }[]) => phases.filter(({ entry }) => entry === undefined).map(({ pointer }) => `${pointer} is missing`)[0];
