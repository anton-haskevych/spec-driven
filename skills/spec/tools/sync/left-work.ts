import { claimsOf } from "../claims/claim-store";
import { isHere } from "../claims/on-this-computer";
import type { Git } from "../core/git";
import { processGone, processHolder } from "../core/pid-file";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { openPrBranches } from "../plan/shared-branches";
import { confirmedRecord } from "../record/confirmed";
import { SAVED_REFS } from "../sessions/saved-copy";
import { bringCommits, HEADS, missingHere, type FetchingClone } from "./fetch";
import { remoteRefs } from "./remote-refs";

// Brings the commits that somebody who continues a phase wants to see: copies of unsaved work, and the branches of phases that
// others hold and of PRs that are not merged. Rounds only list them, because a copy can take longer than a round may.

const FEW = 4;
const LARGE_MS = 60_000;
// Longer than one of its turns takes.
const TURN_MS = 6 * LARGE_MS;

function wantedCommits(hub: Hub, project: string, named: readonly string[]): string[] {
  const refs = remoteRefs(hub, project), claims = claimsOf(hub, project), record = confirmedRecord(hub, project);
  if (!refs.ok) return [];
  const branches = [...named, ...claims.ok ? claims.value.filter((claim) => !isHere(claim)).flatMap(({ branch }) => branch ?? []) : [], ...record.ok ? openPrBranches(record.value) : []];
  const copies = [...refs.value.tips].flatMap(([ref, tip]) => ref.startsWith(`${SAVED_REFS}/`) ? [tip] : []);
  return [...new Set([...branches.flatMap((name) => refs.value.tips.get(HEADS + name) ?? []), ...copies])];
}

export const isWorkMissing = (hub: Hub, project: string, git: Git): boolean => missingHere(git, wantedCommits(hub, project, [])).length > 0;

export async function bringLeftWork(hub: Hub, project: string, clone: FetchingClone, commonDir: string, named: readonly string[], now: () => number): Promise<void> {
  const missing = missingHere(clone.git, wantedCommits(hub, project, named)), name = `bring ${commonDir}`, holder = processHolder(process.pid);
  for (let at = 0; at < missing.length; at += FEW) {
    const turn = bookkeeping.takeLease(hub, name, holder, now(), TURN_MS, processGone);
    if (!turn.ok || !turn.value) return;
    const few = missing.slice(at, at + FEW);
    let absent: Set<string>;
    try { absent = await bringCommits(clone, few, LARGE_MS); } finally { bookkeeping.giveBackLease(hub, turn.value); }
    // Origin is away. The next round that lists them starts this again.
    if (absent.size === few.length) return;
  }
}
