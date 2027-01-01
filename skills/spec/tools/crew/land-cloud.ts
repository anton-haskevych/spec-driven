import { distanceFrom, fastForward } from "../core/fast-forward";
import { activeBranch, originUrl, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import type { Result } from "../core/result";
import { leasePush, NETWORK } from "../core/remote-push";
import { pushBranch, SAVE, type PushGate } from "../publish/push";
import type { Brought } from "./actions/carry-cloud";
import { changedCheckout, changedRefs } from "./prepare-cloud-branch";
import { contains } from "../core/contains-commit";

// The phase's branch, on origin and in its folder, takes what a cloud worker pushed. Never by force.

export interface PhaseBranch {
  landed?: { tip: string; branch: string; origin: string };
  branch: string;
  main: string;
  gate: PushGate;
  // Why this commit may not go there now, though nothing is wrong with it.
  closed(commit: string): string | undefined;
}

// `behind`: origin has it, and why the folder doesn't.
export type Landed = Exclude<Brought, { kind: "done" }> | { kind: "done"; behind?: string };

const waits = (reason: string) => ({ kind: "waits", reason } as const);

export function landOnPhaseBranch(git: Git, tip: string, at: PhaseBranch): Landed {
  const { branch } = at, open = activeBranch(git);
  if (!open.ok || open.value !== branch) return waits(`its folder has ${open.ok ? open.value : "no branch"} open instead of ${branch}`);
  const there = published(git, branch);
  if (!there.ok) return waits(there.reason);
  const own = distanceFrom(git, "HEAD", there.value);
  if (!own.ok) return waits(own.reason);
  // Their own ticks would be given back if the cloud's commits went past them.
  const sent = own.value.ahead ? push(git, at) : undefined;
  if (sent && sent.kind !== "done") return waits(sent.kind === "waits" ? sent.reason : `its folder has commits that can't leave (${sent.text})`);
  const isThere = contains(git, `refs/remotes/origin/${branch}`, tip), fits = contains(git, tip, `refs/remotes/origin/${branch}`);
  if (isThere === "unknown" || fits === "unknown") return waits(`nobody can tell yet whether ${tip.slice(0, 7)} fits on ${branch}`);
  if (!isThere && !fits) return { kind: "back", about: "moved", text: `${branch} has commits that yours lack. Merge origin/${branch} into your own branch with --no-ff.` };
  const landed = isThere ? undefined : push(git, at, tip);
  if (landed && landed.kind !== "done") return landed;
  const moved = fastForward(git, `refs/remotes/origin/${branch}`);
  return { kind: "done", ...(!moved.ok && !isAt(git, branch) && { behind: moved.inTheWay.length ? `edits in the way: ${moved.inTheWay.join(", ")}` : moved.reason }) };
}

export function stillLanded(git: Git, tip: string, { branch, landed }: PhaseBranch): boolean {
  if (!landed || landed.tip !== tip || landed.branch !== branch || changedCheckout(git, branch, tip)) return false;
  const origin = originUrl(git);
  const push = git.out(["remote", "get-url", "--push", "--all", "origin"]);
  return origin.ok && push.ok && origin.value === landed.origin && push.value === origin.value
    && !changedRefs(git, new Map([["refs/heads/" + branch, tip]]));
}

// Whether the folder is exactly where origin is.
export function isAt(git: Git, branch: string): boolean {
  const distance = distanceFrom(git, "HEAD", `refs/remotes/origin/${branch}`);
  return distance.ok && distance.value.ahead === 0 && distance.value.behind === 0;
}

export function restoreCheckout(git: Git, cwd: string, branch: string) {
  return git.out(["worktree", "add", "-q", "--force", cwd, branch], NETWORK).ok;
}

export function deleteCloudBranch(git: Git, ref: string, at: string): Result<void> {
  const removed = leasePush(git, ref, at, `:${ref}`);
  if (removed.kind === "pushed") return { ok: true, value: undefined };
  const listed = networkGit(git).out(["ls-remote", "origin", ref], NETWORK);
  if (!listed.ok) return listed;
  return listed.value ? { ok: false, reason: "the worker branch still exists. Check its latest push before closing" } : { ok: true, value: undefined };
}

function published(git: Git, branch: string): Result<string> {
  const ref = `refs/remotes/origin/${branch}`, fetched = networkGit(git).out(["fetch", "-q", "origin", `+refs/heads/${branch}:${ref}`], NETWORK);
  return fetched.ok ? git.out(["rev-parse", "--verify", "-q", `${ref}^{commit}`]) : { ok: false, reason: `${branch} could not be read on origin (${fetched.reason})` };
}

// Without a commit: what the folder has.
export function push(git: Git, { branch, main, gate, closed }: PhaseBranch, commit?: string): Brought {
  const why = closed(commit ?? "HEAD");
  if (why) return waits(why);
  const pushed = pushBranch(git, { defaultBranch: main }, { ...SAVE, gate, ...(commit !== undefined && { commit }) });
  if (pushed.kind === "pushed") return { kind: "done" };
  return pushed.kind === "refused" && pushed.hold?.inCommits ? { kind: "back", about: "key", text: pushed.reason } : waits(`${branch} was not pushed (${pushed.reason})`);
}
