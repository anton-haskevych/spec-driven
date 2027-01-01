import { heldBy } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import { read, type Hub } from "../hub/open";
import { pullsOfBranch } from "../pr/seen-pulls";
import { pullOf, whyCommitsStay } from "../publish/branch-rules";
import type { PhaseFolder } from "../sessions/phase-folders";
import type { Held, InTheWay } from "../sessions/saved-edits-rules";
import { storedMain } from "./tips";

export interface Leaving { branch: string; held?: Held }

// Why the commits of a folder don't go to their branch by themselves, by what the hub knows. Whoever sends them asks this, and
// so does closing before it leaves them to the sender. "quiet": nobody has to hear it.
export function whyCommitsWait(hub: Hub, project: string, row: PhaseFolder, { branch, held }: Partial<Leaving>): InTheWay | "quiet" | undefined {
  const pulls = branch ? pullsOfBranch(hub, project, branch) : { ok: true as const, value: [] }, main = storedMain(hub, project);
  const holder = read(hub, (db) => claimsIn(db, project).find(({ spec, phase }) => spec === row.spec && phase === row.phase));
  if (!pulls.ok || !main.ok || !holder.ok) return "quiet";
  const pull = pullOf(pulls.value, main.value?.name, () => false), isYours = holder.value ? heldBy(holder.value, row) : row.isReleased;
  return whyCommitsStay({ isYours, ...(branch && { branch }), ...(main.value && { main: main.value.name }), ...(pull && { pull }), ...(held && { held }) });
}
