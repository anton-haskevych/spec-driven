import { claimListing } from "../claims/claim-store";
import type { RemoteClaimListing } from "../claims/remote-read";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { read } from "../hub/open";
import type { PrLists } from "../pr/gh-lists";
import { storedLists } from "../pr/seen-pulls";
import { gitRecordPort } from "../record/ref";
import { catchUp, sharedRecord, type SharedRecord } from "../record/shared-record";
import { fromHub } from "../workspaces/clone-hub";
import { storedMain } from "./tips";

// What the remote last said, as every session of this computer shares it. Read in one look: an old plan beside newer
// claims would show a finished phase as open and free.
export interface Shared {
  // When its oldest part was read.
  readAt: number;
  // Why the last try to read it failed.
  problem?: string;
  record: SharedRecord;
  claims: Result<RemoteClaimListing>;
  main?: { name: string; tip: string };
  pulls: SharedPulls;
}

// GitHub answers for itself: it can be down while everything else is current.
export interface SharedPulls {
  // When GitHub last answered. 0: never.
  readAt: number;
  // Why it didn't when it was last asked.
  problem?: string;
  lists: PrLists;
}

// Undefined: there is no hub to read, or no round has read this project yet. Then a clone has what it fetched itself.
export function readShared(git: Git): Shared | undefined {
  const blobs = gitRecordPort(git);
  if (!blobs) return undefined;
  return fromHub(git, (hub, project) => {
    catchUp(git, blobs, hub, project);
    const found = read(hub, (db): Shared | undefined => {
      const times = db.query<{ claims: number | null; main: number | null; prs: number | null; problem: string | null }, [string]>("SELECT claims_at AS claims, main_at AS main, prs_at AS prs, prs_problem AS problem FROM synced WHERE project = ?").get(project);
      const record = sharedRecord(hub, project), main = storedMain(hub, project), lists = storedLists(hub, project);
      const readAt = Math.min(record?.readAt ?? 0, times?.claims ?? 0, times?.main ?? 0);
      if (!record || !main.ok || !lists.ok || !readAt) return undefined;
      const pulls = { readAt: times?.prs ?? 0, lists: lists.value, ...(times?.problem && { problem: times.problem }) };
      return { readAt, record, pulls, claims: claimListing(hub, project), ...(main.value && { main: main.value }), ...(record.problem !== undefined && { problem: record.problem }) };
    });
    return found.ok ? found.value : undefined;
  });
}
