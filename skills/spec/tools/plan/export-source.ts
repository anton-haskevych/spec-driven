import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { JoinedPlan } from "./state-source";
import type { SpecPlanFiles } from "./tidy";

export function exportText(file: string): string | undefined {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync(file) !== file) return;
  return readFileSync(file, "utf8");
}

export function exportPointers(plan: JoinedPlan) {
  const paths = plan.phases.map(phase => phase.file);
  if (new Set(paths).size === paths.length && paths.every(path => /^phases\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(path)))
    return paths;
}

export function exportSource(dir: string, plan: JoinedPlan): SpecPlanFiles | undefined {
  try {
    const pointers = exportPointers(plan);
    const progress = exportText(join(dir, "progress.md"));
    if (!pointers || progress === undefined) return;
    const phases = pointers.flatMap(pointer => {
      const text = exportText(join(dir, pointer));
      return text === undefined ? [] : [{ pointer, text }];
    });
    return { progress, phases };
  } catch { return; }
}
