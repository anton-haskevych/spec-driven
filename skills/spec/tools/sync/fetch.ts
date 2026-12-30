import type { RemoteClaims } from "../claims/claim-store";
import { claimBodies, claimMessages, type ClaimTip } from "../claims/origin-claims";
import { remoteClaims } from "../claims/remote";
import { CLAIM_REFS } from "../claims/remote-payload";
import { FETCH_COMMITS } from "../core/remote-git";
import { fullCommit } from "../core/commit";
import { gitFailureReason, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { directTip, moveTracking } from "../core/tracking-ref";
import { FIRST_HISTORY_MS, hasBoardCommit } from "../record/ref";
import { SAVED_REFS } from "../sessions/saved-copy";
import type { CloudTip } from "./cloud-tips";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";

export interface NewestCommit {
  name: string;
  tip: string;
  person: string;
  subject: string;
}

// What the hub has already: claims by commit, and tips by branch name.
export interface Known {
  record?: string | undefined;
  claims: ReadonlySet<string>;
  tips: ReadonlyMap<string, string>;
}

// The remote at one moment. Of main and the branches only those that moved.
export interface RemoteState {
  tracked?: boolean;
  transferProblem?: string;
  record?: string;
  claims: Result<RemoteClaims>;
  main?: NewestCommit;
  branches: readonly NewestCommit[];
  // Which of the branches that are open in a folder it has.
  has?: ReadonlyMap<string, boolean>;
  // Of the workers in Claude's cloud, moved or not.
  cloud?: readonly CloudTip[];
  // Every branch and every copy of unsaved work, by ref. Absent: nobody asked for them.
  left?: ReadonlyMap<string, string>;
}

export interface FetchingClone {
  cwd: string;
  git: Git;
  network: AsyncRunner;
}

// Branches by name: those open in a folder, and those of cloud workers. `left`: also list what others may have left.
export interface Watched { folders: readonly string[]; cloud: readonly string[]; left?: boolean }

interface Advertised {
  record?: string;
  claims: ClaimTip[];
  main?: { name: string; tip: string };
  branches: { name: string; tip: string }[];
  left: Map<string, string>;
}

export const HEADS = "refs/heads/";

// Two calls at most: what the remote has, and the commits that are missing here. The refs that say what is on the
// remote move for the board and main only. A person may compare a branch of theirs with its ref before they force a push.
// The commits of cloud workers and of what others left are not fetched: one that can't be had would keep everybody's board old.
export async function readRemote(clone: FetchingClone, { folders, cloud, left = false }: Watched, known: Known): Promise<Result<RemoteState>> {
  const { git } = clone;
  const recordBefore = directTip(git, RECORD_TRACKING_REF);
  const listed = await online(clone, ["ls-remote", "--symref", "origin", "HEAD", RECORD_REF, `${CLAIM_REFS}/*`, ...(left ? [`${SAVED_REFS}/*`, `${HEADS}*`] : [...folders, ...cloud].map((name) => HEADS + name))]);
  if (!listed.ok) return listed;
  const seen = parseAdvertised(listed.value, new Set([...folders, ...cloud]));
  if (!seen.ok) return seen;
  const inCloud = new Set(cloud), branches = seen.value.branches.filter(({ name }) => !inCloud.has(name));
  const { record, main, claims } = seen.value, others = left && { left: seen.value.left };
  const mainRef = main && `refs/remotes/origin/${main.name}`;
  const mainBefore = mainRef && directTip(git, mainRef);
  const unread = claims.filter(({ sha }) => !known.claims.has(sha));
  const watched = new Map(seen.value.branches.map(({ name, tip }) => [name, tip]));
  const observations = cloud.map(branch => ({ branch, tip: watched.get(branch) }));
  const changed = record && record !== known.record ? record : undefined;
  const missing = missingHere(git, [changed, main?.tip, ...branches.map(({ tip }) => tip), ...unread.map(({ sha }) => sha)].flatMap((sha) => sha ?? []));
  if (missing.length > 0) {
    const cold = changed && recordBefore?.kind === "absent" && missing.includes(changed);
    const fetched = await online(clone, [...FETCH_COMMITS, "--stdin", "origin"], missing.map(sha => sha + "\n").join(""), cold ? FIRST_HISTORY_MS : undefined);
    if (!fetched.ok) return { ok: true, value: { transferProblem: fetched.reason, branches: [], cloud: observations, ...others,
      ...(!changed && record && { record }), claims: unread.length ? fetched : readClaims(git, claims, unread) } };
  }
  const uncertain = changed && (!hasBoardCommit(git, changed) || (known.record && !hasBoardCommit(git, known.record)));
  const tracked = changed && !uncertain && recordBefore && moveTracking(git, RECORD_TRACKING_REF, recordBefore, { kind: "at", sha: changed });
  if (main && mainRef && mainBefore) moveTracking(git, mainRef, mainBefore, { kind: "at", sha: main.tip });
  const moved = newestOf(git, [...(main ? [main] : []), ...branches].filter(({ name, tip }) => known.tips.get(name) !== tip));
  return { ok: true, value: {
    ...(uncertain ? { transferProblem: "cannot verify board history" } : record && { record }),
    ...(tracked && tracked.kind === "at" && { tracked: true }),
    claims: readClaims(git, claims, unread),
    ...(main && moved.has(main.name) && { main: moved.get(main.name) }),
    branches: branches.flatMap(({ name }) => (name === main?.name ? [] : moved.get(name) ?? [])),
    has: new Map(folders.filter((name) => name !== main?.name && !inCloud.has(name)).map((name) => [name, branches.some((branch) => branch.name === name)])),
    cloud: observations,
    ...others,
  } };
}

async function online({ cwd, network }: FetchingClone, args: readonly string[], stdin?: string, timeoutMs = NETWORK.timeoutMs): Promise<Result<string>> {
  const result = await network.run(["git", ...args], { ...NETWORK, timeoutMs, cwd, ...(stdin !== undefined && { stdin }) });
  return result.code === 0 ? { ok: true, value: result.stdout } : { ok: false, reason: gitFailureReason(result.stderr) || `git ${args[0]} exit ${result.code}` };
}

export function parseAdvertised(text: string, wanted: ReadonlySet<string>): Result<Advertised> {
  const seen: Advertised = { claims: [], branches: [], left: new Map() };
  let mainName: string | undefined;
  for (const line of text.split("\n").filter(Boolean)) {
    const [sha = "", ref = ""] = line.split("\t");
    if (ref === "HEAD" && sha.startsWith(`ref: ${HEADS}`)) mainName = sha.slice(`ref: ${HEADS}`.length);
    else if (!fullCommit(sha)) return { ok: false, reason: "the remote's answer can't be read" };
    else if (ref === "HEAD" && mainName) seen.main = { name: mainName, tip: sha };
    else if (ref === RECORD_REF) {
      if (seen.record || /^0+$/.test(sha) || line !== sha + "\t" + RECORD_REF) return { ok: false, reason: "ambiguous origin board advertisement" };
      seen.record = sha;
    }
    else if (ref.startsWith(`${CLAIM_REFS}/`)) seen.claims.push({ ref, sha });
    else if (ref.startsWith(`${SAVED_REFS}/`)) seen.left.set(ref, sha);
    else if (ref.startsWith(HEADS)) {
      seen.left.set(ref, sha);
      if (wanted.has(ref.slice(HEADS.length))) seen.branches.push({ name: ref.slice(HEADS.length), tip: sha });
    }
  }
  return { ok: true, value: seen };
}

export function missingHere(git: Git, shas: readonly string[]): string[] {
  if (shas.length === 0) return [];
  const checked = git.out(["cat-file", "--batch-check"], { stdin: shas.map((sha) => sha + "\n").join(""), env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } });
  const lines = checked.ok ? checked.value.split("\n") : [];
  return [...new Set(shas.filter((_, index) => !lines[index]?.includes(" commit ")))];
}

// What a known commit says is in the hub already.
function readClaims(git: Git, all: readonly ClaimTip[], unread: readonly ClaimTip[]): Result<RemoteClaims> {
  const shas = new Map(all.map(({ ref, sha }) => [ref.slice(CLAIM_REFS.length + 1).replace("/", "#"), sha]));
  if (unread.length === 0) return { ok: true, value: { shas, read: [] } };
  const listing = claimMessages(git, unread);
  if (!listing.ok) return listing;
  const read = remoteClaims({ remote: "origin", listing: listing.value });
  if (!read.ok) return read;
  const bodies = claimBodies(listing.value);
  return { ok: true, value: { shas, read: read.value.map((claim) => ({ ...claim, body: bodies.get(claim.sha) ?? "" })) } };
}

function newestOf(git: Git, tips: readonly { name: string; tip: string }[]): Map<string, NewestCommit> {
  if (tips.length === 0) return new Map();
  const log = git.run(["log", "--no-walk=unsorted", "--format=%H%x1f%an%x1f%s", ...new Set(tips.map(({ tip }) => tip)), "--"]).stdout;
  const said = new Map(log.split("\n").map((line) => line.split("\x1f")).map(([sha = "", person = "", subject = ""]) => [sha, { person, subject }]));
  return new Map(tips.map(({ name, tip }) => [name, { name, tip, person: "", subject: "", ...said.get(tip) }]));
}

// Answers with those that could not be had.
export async function bringCommits(clone: FetchingClone, commits: readonly string[], timeoutMs?: number): Promise<Set<string>> {
  const missing = missingHere(clone.git, [...new Set(commits)]);
  const fetch = (ids: string[]) => online(clone, [...FETCH_COMMITS, "--stdin", "origin"], ids.join("\n") + "\n", timeoutMs);
  const unavailable = new Set<string>();
  const batch = 16;
  for (let i = 0; i < missing.length; i += batch) {
    const ids = missing.slice(i, i + batch);
    if ((await fetch(ids)).ok) continue;
    const left = missingHere(clone.git, ids);
    await Promise.all(left.map(async id => {
      if (ids.length === 1 || !(await fetch([id])).ok) unavailable.add(id);
    }));
  }
  return unavailable;
}
