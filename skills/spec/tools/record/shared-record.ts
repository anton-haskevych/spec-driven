import type { Git } from "../core/git";
import type { Hub } from "../hub/open";
import { read } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import { confirmedIn, storedTip } from "./confirmed";
import { storeWrite } from "./confirm-write";
import { gitHistory } from "./git-history";
import { directRecordTip, type RecordPort } from "./ref";
import { unsentIn, type UnsentChange } from "./unsent";
import type { RecordView } from "./view";

// Commands read the remote every 15 s when they are used. After a minute something is wrong, and nothing is decided.
const LIVE_MS = 60_000;

export const isLive = (readAt: number, now: number) => now - readAt <= LIVE_MS;

// The board as every session of this computer shares it.
export interface SharedRecord {
  // When it was read. 0: never, and there is no view.
  readAt: number;
  view?: RecordView;
  // This computer's changes that `view` doesn't have.
  unsent: readonly UnsentChange[];
  // Why the last try to read it failed.
  problem?: string;
}

// One look: a change that was just sent is either in the board or still waits, never both or neither.
export function sharedRecord(hub: Hub, project: string): SharedRecord | undefined {
  const row = read(hub, (db): SharedRecord => {
    const { at, problem } = db.query<{ at: number | null; problem: string | null }, [string]>("SELECT record_at AS at, problem FROM synced WHERE project = ?").get(project) ?? {};
    const unsent = unsentIn(db, project), why = problem ? { problem } : {};
    return at ? { readAt: at, unsent, view: confirmedIn(db, project), ...why } : { readAt: 0, unsent, ...why };
  });
  return row.ok ? row.value : undefined;
}

// Which record the hub has, and how old that reading is.
export function recordReading(git: Git, now: Date): { tip: string; ageMs: number } | undefined {
  return fromHub(git, (hub, project) => {
    const tip = storedTip(hub, project), read = sharedRecord(hub, project);
    return tip.ok && tip.value !== undefined && read?.readAt ? { tip: tip.value, ageMs: Math.max(0, now.getTime() - read.readAt) } : undefined;
  });
}

// This clone can have pushed a change that never reached the hub. No network.
export function catchUp(git: Git, blobs: Pick<RecordPort, "blobIdsByPath" | "readBlobs">, hub: Hub, project: string): void {
  const own = directRecordTip(git), stored = storedTip(hub, project);
  if (own?.kind === "at" && stored.ok && stored.value !== undefined && stored.value !== own.sha) storeWrite(hub, project, gitHistory(git, blobs), own.sha, 0);
}

export function recordFromHub(git: Git, blobs: Pick<RecordPort, "blobIdsByPath" | "readBlobs">): SharedRecord | undefined {
  return fromHub(git, (hub, project) => {
    catchUp(git, blobs, hub, project);
    return sharedRecord(hub, project);
  });
}
