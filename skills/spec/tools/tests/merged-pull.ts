import { change } from "../hub/change";
import type { Hub } from "../hub/open";
import { valueOf } from "./hub-fixture";

// PR #7 of a branch, which went into main as this commit, as a look at GitHub leaves it.
export function storeMergedPull(hub: Hub, project: string, branch: string, mergeCommit: string): void {
  const answer = JSON.stringify({ number: 7, headRefName: branch, state: "MERGED", baseRefName: "main", isCrossRepository: false, mergeCommit: { oid: mergeCommit } });
  valueOf(change(hub, (db) => (db.run("INSERT OR REPLACE INTO pulls (project, number, branch, state, draft, seen_at, answer) VALUES (?, 7, ?, 'MERGED', 0, 1, ?)", [project, branch, answer]), { ok: true, value: undefined, events: "bookkeeping" })));
}
