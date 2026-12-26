import { join } from "node:path";
import { cardProblems, missingCardProblems } from "../cards/check";
import { RECORD_REF } from "../record/layout";
import type { RecordView } from "../record/view";
import { error, type Issue } from "./issue";

// A record document has no file in the tree: it is named by the ref it lives on.
export function recordDocFile(projectDir: string, path: string): string {
  return join(projectDir, RECORD_REF, path);
}

export function cardIssues(projectDir: string, view: RecordView | undefined, specs?: Parameters<typeof cardProblems>[1], only?: string): Issue[] {
  if (!view) return [];
  const node = only && specs?.get(only);
  const problems = only ? missingCardProblems(view, new Map(node ? [[only, node]] : [])) : cardProblems(view, specs);
  return problems.map(({ path, problem }) => error(recordDocFile(projectDir, path), problem));
}
