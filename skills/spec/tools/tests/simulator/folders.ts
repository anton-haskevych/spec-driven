import { claimsOf } from "../../claims/claim-store";
import { read, type Hub } from "../../hub/open";
import { pushGateOn } from "../../plan/push-hold";
import { pullsOfBranch } from "../../pr/seen-pulls";
import { pullOf } from "../../publish/branch-rules";
import { phaseFolders } from "../../sessions/phase-folders";
import { savedRef, type OwnCopy } from "../../sessions/saved-copy";
import type { Held } from "../../sessions/saved-edits-rules";
import { whyCommitsWait } from "../../sync/why-commits-wait";
import type { Pushed } from "../../sync/saved-edits";
import type { FolderPorts, WorkPorts } from "../../sync/send-work";
import { valueOf } from "../hub-fixture";
import { Died, type FolderCopy, type SharedOrigin } from "./shared-origin";

// What each session has in its folder, and what Git would do with it. A commit with "key" in its name holds a secret.

// `edits`: the newest version of each file, by a number that no other version has. `made`: which folder it is at its path.
export interface Folder { path: string; made: number; session: string; branch: string; commits: string[]; edits: Versions; pushed: Set<string>;
  isDeleted?: true;
  // When its last turn ended. Absent: it changed since.
  turnAt?: number }

type Versions = Record<string, number>;
type File = "a" | "b";
const isEdited = ({ edits }: Pick<Folder, "edits">) => Object.keys(edits).length > 0;

const UNREACHABLE = { kind: "offline", reason: "origin unreachable" } as const;
const isPrefix = (short: readonly string[], long: readonly string[]) => short.every((sha, at) => long[at] === sha);

export function foldersOf(origin: SharedOrigin, line: { offline: boolean }, { hub, project, person, sessions }: { hub: Hub; project: string; person: string; sessions: readonly string[] }) {
  // The first session of each person works on the same branch.
  const all = sessions.map((session, at): Folder => ({ path: `/${person}/${session}`, made: 1, session, branch: at === 0 ? "feat/alpha" : "feat/beta-pr-b", commits: [], edits: {}, pushed: new Set() }));
  const wrong: string[] = [], dropped: Dropped[] = [];
  // What each commit changed and in which folder it was made, and what each copy had.
  const contents = new Map<string, { edits: Versions; made: number; path: string }>(), sent = new Map<string, FolderCopy>();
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

  // Next to a commit that stays, the copy has what all of them changed.
  const changedIn = (folder: Folder): Versions => {
    const ahead = aheadOf(folder);
    return Object.assign({}, ...ahead.some((sha) => sha.includes("key")) ? ahead.map((sha) => contents.get(sha)?.edits) : [], folder.edits);
  };

  // By what its computer knows at that moment.
  function mayMove({ session, branch }: Folder, sent: readonly string[]) {
    const held = valueOf(claimsOf(hub, project)), rows = valueOf(phaseFolders(hub, project)).filter((row) => row.session === session);
    const isFree = (at: { spec: string; phase: string }) => !held.some((claim) => claim.spec === at.spec && claim.phase === at.phase);
    if (!held.some((claim) => claim.session === session) && !rows.some((row) => row.isReleased && isFree(row))) wrong.push(`${session} pushed ${branch} and has no phase`);
    const seen = valueOf(read(hub, (db) => db.query<{ number: number; state: string; draft: number }, [string, string]>("SELECT number, state, draft FROM pulls WHERE project = ? AND branch = ? AND state <> 'CLOSED' ORDER BY number DESC LIMIT 1").get(project, branch)));
    if ((seen?.state === "MERGED" && !sent.includes(`merge${seen.number}`)) || (seen?.state === "OPEN" && !seen.draft)) wrong.push(`${session} pushed ${branch}, and its PR is ${seen.state}`);
  }

  // A ref only moves from what was sent last.
  const swap = (ref: string, last: string | undefined, does: () => void) => push((): Pushed => {
    const there = origin.copies.get(ref)?.sha;
    if (there !== last) return { kind: "elsewhere", ref, ...(there && { sha: there }) };
    does();
    return { kind: "pushed" };
  });

  const portsOf = (folder: Folder): FolderPorts => ({
    made: String(folder.made),
    whereabouts(sha, edited) {
      const copy = sent.get(sha)!, inIt = [copy.edits, ...copy.commits.filter((each) => !folder.commits.includes(each)).map((each) => contents.get(each)!.edits)];
      const files = Object.entries(Object.assign({}, ...inIt.toReversed()) as Versions);
      const isThere = (file: string, version: number) => folder.commits.some((each) => { const commit = contents.get(each), is = commit?.edits[file] ?? 0; return is === version || (edited !== undefined && is > version && commit?.made === folder.made); });
      return { ok: true, value: { files: files.map(([file]) => file), lost: files.filter(([file, version]) => !edited?.includes(file) && !isThere(file, version)).map(([file]) => file) } };
    },
    look() {
      const ahead = aheadOf(folder), key = ahead.find((sha) => sha.includes("key"));
      return { ok: true, value: { head: folder.commits.at(-1) ?? "base", branch: folder.branch, edited: Object.keys(folder.edits), ahead: ahead.length, ...(key && { held: { what: `${key} has src/key.ts, which holds what looks like a key`, wayOut: "Take it out" } satisfies Held }) } };
    },
    contains: (tip, commit) => folder.commits.slice(0, folder.commits.indexOf(tip) + 1).includes(commit),
    push(sha, branch, board) {
      const hold = pushGateOn(board)(branch), mine = folder.commits.slice(0, folder.commits.indexOf(sha) + 1), there = origin.branches.get(branch) ?? [];
      if (hold) return { kind: "waits", reason: hold.reason };
      if (line.offline) return UNREACHABLE;
      if (!isPrefix(there, mine)) return { kind: "gone", reason: "it went on without it", isBehind: true };
      mayMove(folder, mine);
      const pushed = push(() => (origin.branches.set(branch, mine), { kind: "pushed" as const }));
      if (pushed.kind === "pushed") for (const each of mine) folder.pushed.add(each);
      return pushed;
    },
    save({ spec, phase, by, last, after }) {
      const ahead = aheadOf(folder), commits = ahead.some((sha) => sha.includes("key")) ? [] : ahead, tree = JSON.stringify([folder.edits, ahead]);
      if (!isEdited(folder) && !ahead.length) return { kind: "nothing" };
      if (last?.tree === tree) return { kind: "same", copy: last };
      const ref = last?.ref ?? savedRef({ spec, phase }, by, after), copy = { ref, sha: `copy${++made}`, made: String(folder.made), tree, parents: commits.join(" "), leftOut: [] };
      const content = { sha: copy.sha, path: folder.path, made: folder.made, edits: changedIn(folder), commits };
      sent.set(copy.sha, content);
      const pushed = swap(ref, last?.sha, () => origin.copies.set(ref, content));
      return pushed.kind === "pushed" ? { kind: "saved", copy } : pushed;
    },
  });

  const find = (session: string) => all.find((each) => each.session === session)!;
  // Whatever origin has of it by then may not go.
  const drop = (folder: Folder, isFolderGone: boolean) => {
    for (const { sha, path, edits, commits } of origin.copies.values()) if (path === folder.path) dropped.push({ path, made: folder.made, copy: sha, isFolderGone, edits, commits: isFolderGone ? commits : [] });
    folder.edits = {};
    delete folder.turnAt;
  };

  return {
    all, wrong, dropped, contents, changedIn, of: find,
    ports: { folder: (path) => { const found = all.find((each) => each.path === path); return found && !found.isDeleted ? portsOf(found) : undefined; },
      forget: ({ ref, sha }: OwnCopy) => swap(ref, sha, () => origin.copies.delete(ref)) } satisfies Pick<WorkPorts, "folder" | "forget">,
    // The commits that go to their branch without being asked, as whoever closes judges it.
    leaving(session: string, at: { spec: string; phase: string }) {
      const folder = find(session), open = aheadOf(folder), row = valueOf(phaseFolders(hub, project)).find((each) => each.session === session && each.spec === at.spec && each.phase === at.phase);
      const isFree = row && !open.some((sha) => sha.includes("key")) && whyCommitsWait(hub, project, row, { branch: folder.branch }, (merge) => folder.commits.includes(merge)) === undefined;
      return isFree ? open : [];
    },
    edit(session: string, file: File = "a") {
      const folder = find(session), row = valueOf(phaseFolders(hub, project)).filter((each) => each.folder === folder.path);
      folder.edits[file] = ++made;
      delete folder.turnAt;
      // Who goes on right after dropping some of it is at work. Nobody can tell that from an accident.
      for (const each of dropped) if (each.path === folder.path && !each.isFolderGone && !row.some(({ aside }) => aside.some(({ sha }) => sha === each.copy))) each.isExcused = true;
    },
    commit(session: string, hasKey: boolean, only?: File) {
      const folder = find(session), sha = `${hasKey ? "key" : "work"}${++made}-${session}`, file = only ?? "a";
      // There is no empty commit.
      if (only ? !folder.edits[only] : !isEdited(folder)) folder.edits[file] = ++made;
      const { [file]: one, ...rest } = folder.edits;
      folder.commits.push(sha);
      contents.set(sha, { made: folder.made, path: folder.path, edits: only && one ? { [only]: one } : folder.edits });
      folder.edits = only ? rest : {};
      delete folder.turnAt;
    },
    throwAway: (session: string) => drop(find(session), false),
    remove(session: string) {
      drop(find(session), true);
      find(session).isDeleted = true;
    },
    // It is deleted, and made again from what the remote has.
    remake(session: string) {
      const folder = find(session);
      drop(folder, true);
      delete folder.isDeleted;
      folder.made++;
      folder.commits = [...origin.branches.get(folder.branch) ?? []];
      folder.pushed = new Set(folder.commits);
    },
    // Placing the phase again. Git's part is played: the branch gets the merge, and a commit on top that only this folder has.
    startAgain(session: string) {
      const folder = find(session), there = origin.branches.get(folder.branch) ?? [];
      const lacks = () => pullOf(valueOf(pullsOfBranch(hub, project, folder.branch)), "main", (merge) => folder.commits.includes(merge));
      if (line.offline || folder.isDeleted || isEdited(folder) || lacks()?.state !== "MERGED") return;
      if (!isPrefix(there, folder.commits) && !isPrefix(folder.commits, there)) return;
      if (there.length > folder.commits.length) folder.commits = [...there];
      for (const sha of there) folder.pushed.add(sha);
      const pull = lacks();
      if (pull?.state !== "MERGED" || !pull.mergeCommit) return;
      for (const sha of [pull.mergeCommit, `again${++made}-${session}`]) {
        folder.commits.push(sha);
        contents.set(sha, { made: folder.made, path: folder.path, edits: {} });
      }
      delete folder.turnAt;
    },
    // Brings in what the others pushed.
    merge(session: string) {
      const folder = find(session), there = origin.branches.get(folder.branch) ?? [];
      folder.commits = [...there, ...folder.commits.filter((sha) => !there.includes(sha))];
      for (const sha of there) folder.pushed.add(sha);
    },
  };
}
export type Folders = ReturnType<typeof foldersOf>;

// Edits that were on origin when they went out of their folder.
interface Dropped { path: string; made: number; copy: string; isFolderGone: boolean; edits: Versions; commits: readonly string[]; isExcused?: true }

// They are still on origin, in a copy or in a commit.
export function vanished({ copies, branches }: SharedOrigin, { dropped, contents }: Folders): string[] {
  const held = [...copies.values()], shas = [...held.flatMap(({ commits }) => commits), ...[...branches.values()].flat()];
  // Exactly that version, or a newer one of the same folder.
  const has = (file: string, version: number, from: Dropped) => held.some(({ edits, path, made }) => { const is = edits[file] ?? 0; return is === version || (is > version && path === from.path && made === from.made); })
    || shas.some((sha) => { const commit = contents.get(sha), is = commit?.edits[file] ?? 0; return is === version || (is > version && commit?.path === from.path && commit.made === from.made); });
  return dropped.filter(({ isExcused }) => !isExcused).flatMap((each) => [
    ...Object.entries(each.edits).filter(([file, version]) => !has(file, version, each)).map(([file, version]) => `${each.path}: version ${version} of ${file} was in ${each.copy}, and nobody has it now`),
    // A restart has no change of its own. Placing the phase makes it again.
    ...each.commits.filter((sha) => isEdited(contents.get(sha)!) && !shas.includes(sha)).map((sha) => `${each.path}: ${sha} was in ${each.copy}, and nobody has it now`),
  ]);
}

// By what origin has, without asking the code under test: a PR in review, or a merge that the folder lacks. A closed PR
// changes nothing about either.
function takesNone({ pulls }: SharedOrigin, { branch, commits }: Folder): boolean {
  const newest = pulls.filter(({ headRefName, state }) => headRefName === branch && state !== "CLOSED").at(-1);
  return newest !== undefined && (newest.state === "MERGED" ? !commits.includes(`merge${newest.number}`) : !newest.isDraft);
}

// Once everything has come to rest and each session ended a turn: what is in a folder is on origin as well, and nothing else
// is left there.
export function workLeft(origin: SharedOrigin, { all, changedIn }: Folders, hub: Hub, project: string): string[] {
  const rows = valueOf(phaseFolders(hub, project)), claims = valueOf(claimsOf(hub, project));
  return rows.flatMap((row) => {
    const folder = all.find(({ path }) => path === row.folder)!, name = `${row.session}'s folder for ${row.spec} ${row.phase}`;
    const copy = row.copy && origin.copies.get(row.copy.ref);
    if (copy?.sha !== row.copy?.sha) return [`${name}: this computer knows another copy than origin has`];
    // It gave the phase back, and later turns are no longer about it.
    if (row.isReleased) return [];
    const branch = origin.branches.get(folder.branch) ?? [], open = folder.commits.filter((sha) => !branch.includes(sha)), hasKey = open.some((sha) => sha.includes("key"));
    const holds = claims.some(({ spec, phase, session }) => spec === row.spec && phase === row.phase && session === row.session);
    return [
      ...(isEdited(folder) && !Bun.deepEquals(copy?.edits, changedIn(folder)) ? [`${name}: its edits are not on origin`] : []),
      ...(!hasKey && open.some((sha) => !copy?.commits.includes(sha)) ? [`${name}: ${open} is not on origin`] : []),
      // After an answer that got lost it can take a commit for one that origin lacks.
      ...(!isEdited(folder) && folder.commits.every((sha) => folder.pushed.has(sha)) && copy ? [`${name}: a copy is left`] : []),
      ...(holds && !hasKey && open.length && isPrefix(branch, folder.commits) && !origin.isHeld() && !takesNone(origin, folder) ? [`${name}: ${open} could go to its branch`] : []),
    ];
  });
}

// What was in a folder when its turn ended left with it, also when more turns ended while it was sent.
export function notSent(origin: SharedOrigin, { all }: Folders, hub: Hub, project: string): string[] {
  return valueOf(phaseFolders(hub, project)).flatMap((row) => {
    const { turnAt, edits, commits, branch, session } = all.find(({ path }) => path === row.folder)!, copy = row.copy && origin.copies.get(row.copy.ref), hasEdits = Object.keys(edits).length > 0;
    if (row.isReleased || turnAt === undefined || (row.askedAt ?? 0) < turnAt || commits.some((sha) => sha.includes("key"))) return [];
    const open = commits.filter((sha) => !origin.branches.get(branch)?.includes(sha) && !copy?.commits.includes(sha));
    return (hasEdits && !Bun.deepEquals(copy?.edits, edits)) || open.length ? [`${session}'s turn ended, and ${row.spec} ${row.phase} lacks ${hasEdits ? "its edits " : ""}${open}`] : [];
  });
}

// A key never leaves, whatever else happens.
export const leakedKeys = ({ branches, copies }: SharedOrigin): string[] =>
  [...branches.values(), ...[...copies.values()].map(({ commits }) => commits)].flat().filter((sha) => sha.includes("key")).map((sha) => `${sha} left its computer`);
