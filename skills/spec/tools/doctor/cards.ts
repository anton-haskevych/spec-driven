import { join } from "node:path";
import { cardProblems, missingCardProblems } from "../cards/check";
import { RECORD_REF } from "../record/layout";
import { newPlansIn } from "../plan/saved-new-plan";
import { recordViewOf, type RecordRead } from "../record/read";
import { error, type Issue } from "./issue";

// A record document has no file in the tree: it is named by the ref it lives on.
export function recordDocFile(projectDir: string, path: string): string {
  return join(projectDir, RECORD_REF, path);
}

export function cardIssues(projectDir: string, record: RecordRead, specs?: Parameters<typeof cardProblems>[1], only?: string): Issue[] {
  const view = recordViewOf(record), coming = newPlansIn(record);
  if (!view) return [];
  const node = only && specs?.get(only);
  const problems = only ? missingCardProblems(view, new Map(node ? [[only, node]] : []), coming) : cardProblems(view, specs, coming);
  return problems.map(({ path, problem }) => error(recordDocFile(projectDir, path), problem));
}
