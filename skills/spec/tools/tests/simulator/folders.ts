import { claimsOf } from "../../claims/claim-store";
import { read, type Hub } from "../../hub/open";
import { pushGateOn } from "../../plan/push-hold";
import { phaseFolders } from "../../sessions/phase-folders";
import { savedRef } from "../../sessions/saved-copy";
import type { FolderPorts, WorkPorts } from "../../sync/send-work";
import { valueOf } from "../hub-fixture";
import { Died, type SharedOrigin } from "./shared-origin";

// What each session has in its folder, and what Git would do with it. A commit with "key" in its name holds a secret.

export interface Folder { path: string; session: string; branch: string; commits: string[]; edits: number; pushed: Set<string>;
  // When its last turn ended. Absent: it changed since.
  turnAt?: number }

const UNREACHABLE = { kind: "offline", reason: "origin unreachable" } as const;
const isPrefix = (short: readonly string[], long: readonly string[]) => short.every((sha, at) => long[at] === sha);

export function foldersOf(origin: SharedOrigin, line: { offline: boolean }, { hub, project, person, sessions }: { hub: Hub; project: string; person: string; sessions: readonly string[] }) {
  // The first session of each person works on the same branch.
  const all = sessions.map((session, at): Folder => ({ path: `/${person}/${session}`, session, branch: at === 0 ? "feat/alpha" : "feat/beta-pr-b", commits: [], edits: 0, pushed: new Set() }));
  const wrong: string[] = [];
  let made = 0;
  const push = <T extends object>(does: () => T): T | typeof UNREACHABLE => {
    if (line.offline) return UNREACHABLE;
    const { work: trouble } = origin.trouble;
    origin.trouble.work = undefined;
    const answer = does();
    if (trouble === "dies") throw new Died();
    return trouble ? UNREACHABLE : answer;
  };
  const aheadOf = ({ commits, pushed }: Folder) => commits.filter((sha) => !pushed.has(sha));

  // By what its computer knows at that moment.
  function mayMove({ session, branch }: Folder) {
    const held = valueOf(claimsOf(hub, project)), rows = valueOf(phaseFolders(hub, project)).filter((row) => row.session === session);
    const isFree = (at: { spec: string; phase: string }) => !held.some((claim) => claim.spec === at.spec && claim.phase === at.phase);
    if (!held.some((claim) => claim.session === session) && !rows.some((row) => row.isReleased && isFree(row))) wrong.push(`${session} pushed ${branch} and has no phase`);
    const seen = valueOf(read(hub, (db) => db.query<{ state: string; draft: number }, [string, string]>("SELECT state, draft FROM pulls WHERE project = ? AND branch = ? AND state IS NOT NULL ORDER BY number DESC LIMIT 1").get(project, branch)));
    if (seen?.state === "MERGED" || (seen?.state === "OPEN" && !seen.draft)) wrong.push(`${session} pushed ${branch}, and its PR is ${seen.state}`);
  }

  const portsOf = (folder: Folder): FolderPorts => ({
    look() {
      const ahead = aheadOf(folder), key = ahead.find((sha) => sha.includes("key"));
      return { ok: true, value: { head: folder.commits.at(-1) ?? "base", branch: folder.branch, edited: folder.edits ? ["src/a.ts"] : [], ahead: ahead.length, ...(key && { secret: { commit: key, path: "src/key.ts", why: "holds what looks like a key" } }) } };
    },
    push(sha, branch, board) {
      const hold = pushGateOn(board)(branch), mine = folder.commits.slice(0, folder.commits.indexOf(sha) + 1), there = origin.branches.get(branch) ?? [];
      if (hold) return { kind: "waits", reason: hold.reason };
      if (line.offline) return UNREACHABLE;
      if (!isPrefix(there, mine)) return { kind: "gone", reason: "it went on without it", isBehind: true };
      mayMove(folder);
      const pushed = push(() => (origin.branches.set(branch, mine), { kind: "pushed" as const }));
      if (pushed.kind === "pushed") for (const each of mine) folder.pushed.add(each);
      return pushed;
    },
    save({ spec, phase, by, last }) {
      const ahead = aheadOf(folder), commits = ahead.some((sha) => sha.includes("key")) ? [] : ahead, tree = JSON.stringify([folder.edits, ahead]);
      if (!folder.edits && !ahead.length) return { kind: "nothing" };
      if (last?.tree === tree) return { kind: "same", copy: last };
      const copy = { sha: `copy${++made}`, tree, parents: commits.join(" "), leftOut: [] };
      const pushed = push(() => (origin.copies.set(savedRef({ spec, phase }, by), { sha: copy.sha, edits: folder.edits, commits }), { kind: "pushed" as const }));
      return pushed.kind === "pushed" ? { kind: "saved", copy } : pushed;
    },
  });

  return {
    all, wrong,
    of: (session: string) => all.find((each) => each.session === session)!,
    ports: { folder: (path) => { const found = all.find((each) => each.path === path); return found && portsOf(found); },
      forget: (ref) => push(() => (origin.copies.delete(ref), { kind: "pushed" as const })) } satisfies Pick<WorkPorts, "folder" | "forget">,
    edit(session: string) {
      const folder = all.find((each) => each.session === session)!;
      folder.edits = ++made;
      delete folder.turnAt;
    },
    commit(session: string, hasKey: boolean) {
      const folder = all.find((each) => each.session === session)!;
      folder.commits.push(`${hasKey ? "key" : "work"}${++made}-${session}`);
      folder.edits = 0;
      delete folder.turnAt;
    },
    // Brings in what the others pushed.
    merge(session: string) {
      const folder = all.find((each) => each.session === session)!, there = origin.branches.get(folder.branch) ?? [];
      folder.commits = [...there, ...folder.commits.filter((sha) => !there.includes(sha))];
      for (const sha of there) folder.pushed.add(sha);
    },
  };
}
export type Folders = ReturnType<typeof foldersOf>;

// Once everything has come to rest and each session ended a turn: what is in a folder is on origin as well, and nothing else
// is left there.
export function workLeft(origin: SharedOrigin, { all }: Folders, hub: Hub, project: string): string[] {
  const rows = valueOf(phaseFolders(hub, project)), claims = valueOf(claimsOf(hub, project));
  return rows.flatMap((row) => {
    const folder = all.find(({ path }) => path === row.folder)!, name = `${row.session}'s folder for ${row.spec} ${row.phase}`;
    const copy = origin.copies.get(savedRef(row, { person: row.person, host: row.host, cwd: row.folder }));
    if (copy?.sha !== row.copy?.sha) return [`${name}: this computer knows another copy than origin has`];
    // It gave the phase back, and later turns are no longer about it.
    if (row.isReleased) return [];
    const branch = origin.branches.get(folder.branch) ?? [], open = folder.commits.filter((sha) => !branch.includes(sha)), hasKey = open.some((sha) => sha.includes("key"));
    const holds = claims.some(({ spec, phase, session }) => spec === row.spec && phase === row.phase && session === row.session);
    return [
      ...(folder.edits && copy?.edits !== folder.edits ? [`${name}: its edits are not on origin`] : []),
      ...(!hasKey && open.some((sha) => !copy?.commits.includes(sha)) ? [`${name}: ${open} is not on origin`] : []),
      ...(!folder.edits && !open.length && copy ? [`${name}: a copy is left`] : []),
      ...(holds && !hasKey && open.length && isPrefix(branch, folder.commits) && !origin.isHeld() && !origin.pulls.some(({ headRefName }) => headRefName === folder.branch) ? [`${name}: ${open} could go to its branch`] : []),
    ];
  });
}

// What was in a folder when its turn ended left with it, also when more turns ended while it was sent.
export function notSent(origin: SharedOrigin, { all }: Folders, hub: Hub, project: string): string[] {
  return valueOf(phaseFolders(hub, project)).flatMap((row) => {
    const { turnAt, edits, commits, branch, session } = all.find(({ path }) => path === row.folder)!, copy = row.copy && origin.copies.get(savedRef(row, { person: row.person, host: row.host, cwd: row.folder }));
    if (row.isReleased || turnAt === undefined || (row.askedAt ?? 0) < turnAt || commits.some((sha) => sha.includes("key"))) return [];
    const open = commits.filter((sha) => !origin.branches.get(branch)?.includes(sha) && !copy?.commits.includes(sha));
    return (edits && copy?.edits !== edits) || open.length ? [`${session}'s turn ended, and ${row.spec} ${row.phase} lacks ${edits ? "its edits " : ""}${open}`] : [];
  });
}

// A key never leaves, whatever else happens.
export const leakedKeys = ({ branches, copies }: SharedOrigin): string[] =>
  [...branches.values(), ...[...copies.values()].map(({ commits }) => commits)].flat().filter((sha) => sha.includes("key")).map((sha) => `${sha} left its computer`);
