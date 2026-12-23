import type { Worker } from "./rules/crews";
import { type Git } from "../core/git";
import { resolveSpec } from "../core/spec-folders";
import { entryTasks } from "../plan/entry-tasks";
import type { PlanSource } from "../plan/read-plans";

// First parent, because a merge of main also brings in commits that are not merges.
export function ownCommits(git: Git, start: string | undefined, end: string | undefined): number | undefined {
  if (!start || !end) return;
  const count = git.out(["rev-list", "--count", "--first-parent", "--no-merges", start + ".." + end]);
  return count.ok && /^\d+$/.test(count.value) ? Number(count.value) : undefined;
}

export function doneTaskIds(plans: PlanSource, projectDir: string, { kind, spec, target: id }: Pick<Worker, "kind" | "spec" | "target">): string[] | undefined {
  if (kind !== "execute") return;
  const joined = plans.joined(spec);
  if (joined) return joined.phases.find(p => p.id === id)?.tasks.flatMap(t => t.done ? [t.id] : []);
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return;
  const entry = plans.state(folder).phases.find(p => p.id === id)?.entry;
  return entry === undefined ? undefined : entryTasks(entry).flatMap((task, i) => task.done ? [id + "." + (i + 1)] : []);
}
