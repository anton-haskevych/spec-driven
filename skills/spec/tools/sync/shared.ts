import type { ClaimRow } from "../claims/claim-row";
import { cloudProviders } from "../crew/crew-store";
import { claimsOf } from "../claims/claim-store";
import { gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import { inHub, read } from "../hub/open";
import type { PrLists } from "../pr/gh-lists";
import { storedLists } from "../pr/seen-pulls";
import { gitRecordPort } from "../record/ref";
import { catchUp, sharedRecord, type SharedRecord } from "../record/shared-record";
import { fromHub, projectHere } from "../workspaces/clone-hub";
import { cloudPushes } from "./cloud-tips";
import { lookedAt, type LookedAt } from "./judged-projects";
import { heldBy, type HeldBack } from "./main-folder";
import { storedMain, storedTips } from "./tips";

// What the remote last said, as every session of this computer shares it. Read in one look: an old plan beside newer
// claims would show a finished phase as open and free.
export interface Shared {
  project: string;
  // When its oldest part was read.
  readAt: number;
  // Why the last try to read it failed.
  problem?: string;
  record: SharedRecord;
  claims: Result<readonly ClaimRow[]>;
  main?: { name: string; tip: string };
  // The newest commit of each branch it saw.
  tips: readonly string[];
  cloudProviders?: ReturnType<typeof cloudProviders>;
  cloudPushes: ReadonlyMap<string, number>;
  // Why this clone's main folder stays behind.
  mainFolder?: HeldBack;
  pulls: SharedPulls;
  lookedAt: LookedAt;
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
  const common = gitCommonDir(git);
  if (!blobs || !common.ok) return undefined;
  return fromHub(git, (hub, project) => {
    catchUp(git, blobs, hub, project);
    const found = read(hub, (db): Shared | undefined => {
      const times = db.query<{ claims: number | null; main: number | null; prs: number | null; problem: string | null }, [string]>("SELECT claims_at AS claims, main_at AS main, prs_at AS prs, prs_problem AS problem FROM synced WHERE project = ?").get(project);
      const record = sharedRecord(hub, project), main = storedMain(hub, project), lists = storedLists(hub, project);
      const tips = storedTips(hub, project), mainFolder = heldBy(hub, common.value), pushes = cloudPushes(hub, project);
      const readAt = Math.min(record?.readAt ?? 0, times?.claims ?? 0, times?.main ?? 0);
      if (!record || !main.ok || !lists.ok || !readAt) return undefined;
      const pulls = { readAt: times?.prs ?? 0, lists: lists.value, ...(times?.problem && { problem: times.problem }) };
      return { project, readAt, record, pulls, lookedAt: lookedAt(db, project), cloudProviders: cloudProviders(db, project), claims: claimsOf(hub, project), tips: tips.ok ? [...tips.value.values()] : [], cloudPushes: pushes.ok ? pushes.value : new Map(), ...(mainFolder && { mainFolder }), ...(main.value && { main: main.value }), ...(record.problem !== undefined && { problem: record.problem }) };
    });
    return found.ok ? found.value : undefined;
  });
}

// Where main was in the last round, for a question that needs nothing else.
export function sharedMain(git: Git): Shared["main"] {
  return fromHub(git, (hub, project) => {
    const main = storedMain(hub, project);
    return main.ok ? main.value : undefined;
  });
}

// The same for a question that comes up again and again: the project is found once, and asking starts no Git.
export function mainHeardAt(git: Git): () => string | undefined {
  const here = projectHere(git);
  return () => {
    const main = here && inHub((hub) => storedMain(hub, here.project));
    return main?.ok ? main.value?.tip : undefined;
  };
}
