import type { Git } from "../core/git";
import type { Seamed } from "../core/git-seams";
import { recordPortsOf } from "../sync/write-ports";
import { namedSpec } from "../record/change-kinds";
import type { UnsentChange } from "../record/unsent";
import { crewId } from "../runtime/identity";

// Those of one session about one spec. As long as they wait, others would see that work as undone.
export const madeBy = (session: string, spec: string) => (change: UnsentChange) =>
  aboutSpec(spec)(change) && change.actor !== undefined && crewId(change.actor.ref) === session;

export const aboutSpec = (spec: string) => ({ args }: UnsentChange) => namedSpec(args) === spec;

// Waits for those there are now, and answers with the ones that stay. Undefined: this clone has no board, or nobody can read
// what waits.
export async function sendAndWait(git: Git, deps: Seamed, choose: () => (change: UnsentChange) => boolean): Promise<readonly UnsentChange[] | undefined> {
  const changes = recordPortsOf(git, deps)?.changes, waiting = changes?.waiting();
  if (!changes || !waiting?.ok) return undefined;
  if (!waiting.value.length) return [];
  const markers = new Set(waiting.value.filter(choose()).map(({ marker }) => marker));
  return markers.size ? changes.letLeave(({ marker }) => markers.has(marker)) : [];
}

// For whoever changes or judges the remote's board directly: what was saved here goes first. Answers with why some of it
// stays.
export async function sendFirst(git: Git, deps: Seamed, these: (change: UnsentChange) => boolean = () => true): Promise<string | undefined> {
  const left = await recordPortsOf(git, deps)?.changes?.letLeave(these) ?? [];
  const [first] = left;
  if (!first) return undefined;
  return `${left.length} saved ${left.length === 1 ? "change is" : "changes are"} not on the board yet (#${first.id} ${first.command}${first.problem === undefined ? "" : `: ${first.problem}`})`;
}
