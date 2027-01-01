import { heldBy } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import { read, type Hub } from "../hub/open";
import type { AfterMerge } from "../pr/after-merge";
import { pullsOfBranch } from "../pr/seen-pulls";
import { pullOf, whyCommitsStay } from "../publish/branch-rules";
import type { PhaseFolder } from "../sessions/phase-folders";
import type { Held, InTheWay } from "../sessions/saved-edits-rules";
import { storedMain } from "./tips";

// `head`: the newest of the commits.
export interface Leaving { branch: string; head: string; held?: Held }

// Why the commits of a folder don't go to their branch by themselves, by what the hub knows. Whoever sends them asks this, and
// so does closing before it leaves them to the sender. `hasMerge` is about the commit that would be sent. "quiet": nobody has to hear it.
// `afterMerge`: for whoever passes the reason on.
export function whyCommitsWait(hub: Hub, project: string, row: PhaseFolder, { branch, held }: Partial<Pick<Leaving, "branch" | "held">>, hasMerge: (merge: string) => boolean, afterMerge?: () => AfterMerge): InTheWay | "quiet" | undefined {
  const pulls = branch ? pullsOfBranch(hub, project, branch) : { ok: true as const, value: [] }, main = storedMain(hub, project);
  const holder = read(hub, (db) => claimsIn(db, project).find(({ spec, phase }) => spec === row.spec && phase === row.phase));
  if (!pulls.ok || !main.ok || !holder.ok) return "quiet";
  const pull = pullOf(pulls.value, main.value?.name, hasMerge), isYours = holder.value ? heldBy(holder.value, row) : row.isReleased;
  return whyCommitsStay({ isYours, ...(branch && { branch }), ...(main.value && { main: main.value.name }), ...(pull && { pull }), ...(held && { held }),
    ...(afterMerge && isYours && pull?.state === "MERGED" && { onward: { to: afterMerge(), spec: row.spec, phase: row.phase } }) });
}
