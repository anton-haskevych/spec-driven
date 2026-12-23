import type { Git } from "../core/git";
import type { Hub } from "../hub/open";
import { read } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import { confirmedRecord, storedTip } from "./confirmed";
import { storeWrite } from "./confirm-write";
import { gitHistory } from "./git-history";
import { directRecordTip, type RecordPort } from "./ref";
import type { RecordView } from "./view";

// Commands read the remote every 15 s when they are used. After a minute something is wrong, and nothing is decided.
const LIVE_MS = 60_000;

export const isLive = (readAt: number, now: number) => now - readAt <= LIVE_MS;

// The board as every session of this computer shares it.
export interface SharedRecord {
  // When it was read. 0: never, and there is no view.
  readAt: number;
  view?: RecordView;
  // Why the last try to read it failed.
  problem?: string;
}

export function sharedRecord(hub: Hub, project: string): SharedRecord | undefined {
  const row = read(hub, (db) => db.query<{ at: number | null; problem: string | null }, [string]>("SELECT record_at AS at, problem FROM synced WHERE project = ?").get(project));
  if (!row.ok) return undefined;
  const { at, problem } = row.value ?? {};
  const why = problem ? { problem } : {};
  if (!at) return { readAt: 0, ...why };
  const view = confirmedRecord(hub, project);
  return view.ok ? { readAt: at, view: view.value, ...why } : undefined;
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
