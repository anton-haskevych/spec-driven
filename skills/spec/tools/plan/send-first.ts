import type { Git } from "../core/git";
import { recordPortsOf, type Seamed } from "../core/git-seams";
import { isPlainObject } from "../record/document";
import type { UnsentChange } from "../record/unsent";

export const aboutSpec = (spec: string) => ({ args }: UnsentChange) => isPlainObject(args) && args.spec === spec;

// For whoever changes or judges the remote's board directly: what was saved here goes first. Answers with why some of it
// stays.
export async function sendFirst(git: Git, deps: Seamed, these: (change: UnsentChange) => boolean = () => true): Promise<string | undefined> {
  const left = await recordPortsOf(git, deps)?.changes?.letLeave(these) ?? [];
  const [first] = left;
  if (!first) return undefined;
  return `${left.length} saved ${left.length === 1 ? "change is" : "changes are"} not on the board yet (#${first.id} ${first.command}${first.problem === undefined ? "" : `: ${first.problem}`})`;
}
