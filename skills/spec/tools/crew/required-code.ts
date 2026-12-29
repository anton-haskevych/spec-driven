import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { contains } from "./read-landed-work";
import type { StartFacts } from "./start-evidence";

export function missingCode(git: Git, head: string, { producers }: StartFacts) {
  for (const { spec, id, merges } of producers) {
    if (!merges) continue;
    if (!merges.length || merges.some(sha => !fullCommit(sha) || contains(git, head, sha) !== true))
      return `cannot verify the required merge of ${spec}#${id} in the checkout. Bring in the default branch before starting`;
  }
}

export function checkoutProblem(git: Git, branch: string, facts: StartFacts, expected?: string) {
  const actual = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!actual.ok || actual.value !== branch || !head.ok || (expected && head.value !== expected)) return "the prepared checkout changed";
  return missingCode(git, head.value, facts);
}
