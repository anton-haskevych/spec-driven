import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { LeftOut } from "../sessions/saved-copy";
import { keyWords, LFS_WAY_OUT, WAY_OUT, type Held } from "../sessions/saved-edits-rules";
import { secretIn } from "../sessions/secret-rules";
import { ON_ORIGIN } from "../workspaces/changes";
import { ADDED_LINES, KEPT_BY_LFS, keyOf, secretsAdded, type Reading } from "./added-lines";

// Commits that origin doesn't have yet, and whether one of them may leave without anybody asking for it.

// A cloud worker pushes to a branch of its own without any check of ours. What is only there counts as not on origin yet.
const NOT_ON_ORIGIN = ["--not", "--exclude=origin/cloud/*", ...ON_ORIGIN] as const;

export function commitsToSend(git: Git, head: string): Result<number> {
  const counted = git.out(["rev-list", "--count", head, ...NOT_ON_ORIGIN]);
  return counted.ok ? { ok: true, value: Number(counted.value) } : counted;
}

// The newest commit before `head` that origin has. Empty: it has none of them.
export function newestOnOrigin(git: Git, head: string): Result<string> {
  const missing = git.out(["rev-list", "--first-parent", head, ...NOT_ON_ORIGIN]);
  if (!missing.ok || !missing.value) return missing.ok ? { ok: true, value: head } : missing;
  const parent = git.run(["rev-parse", "--verify", "-q", `${missing.value.split("\n").at(-1)}^`]);
  return { ok: true, value: parent.code === 0 ? parent.stdout.trim() : "" };
}

export const emptyTree = (git: Git): string => {
  const made = git.out(["mktree"], { stdin: "" });
  return made.ok ? made.value : "";
};

// Undefined: it can't be read.
export const blobReader = (git: Git) => (id: string): string | undefined => {
  const read = git.run(["cat-file", "blob", id]);
  return read.code === 0 ? read.stdout : undefined;
};

export type HeldCommit = LeftOut & { commit: string };

// `cleared`: a person said that what looks like a key in these may go.
export type Sending = Pick<Reading, "runsHooks"> & { cleared?: readonly string[] };

// The first commit with a key or a Git LFS file, also one that a later commit takes out again. `tips` are ids, so that what
// was checked is what is pushed, whatever the session commits meanwhile.
export function heldCommit(git: Git, tips: readonly string[], { cleared = [], runsHooks = false }: Sending = {}): Result<HeldCommit | undefined> {
  // Git shows nothing of a merge of more than two branches this way, and a setting can hide the first commit.
  const log = git.run(["-c", "core.quotePath=false", "-c", "log.showRoot=true", "log", "--format=%x00%H%x00%P%x00%B%x00", "--diff-merges=remerge", ...ADDED_LINES, ...tips, ...NOT_ON_ORIGIN, "--"]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  const reading = { blob: blobReader(git), isCommitted: true, runsHooks };
  // Each starts on a line of its own. In a patch no line starts with a NUL, but one can follow a carriage return.
  for (const each of log.stdout.split(/(?:^|\n)\0(?=[0-9a-f]{40})/)) {
    const [commit = "", parents = "", message = "", ...patch] = each.split("\0"), kind = secretIn(message);
    if (cleared.includes(commit)) continue;
    const held = kind ? { path: "its message", ...keyOf(kind) } : parents.split(" ").length > 2 ? { path: "a merge of more than two branches", why: "can't be checked for keys" } : secretsAdded(patch.join("\0"), reading)[0];
    if (held) return { ok: true, value: { ...held, commit } };
  }
  return { ok: true, value: undefined };
}

export const whyHeld = (held: HeldCommit): Held => ({ what: `${held.commit.slice(0, 7)} has ${held.path}, which ${keyWords(held)}`, wayOut: held.why === KEPT_BY_LFS ? LFS_WAY_OUT : WAY_OUT });

// Asked before every push of a branch. When nobody can tell, the commit stays as well.
export function whyItStays(git: Git, sha: string, sending?: Sending): (Held & { unchecked?: true }) | undefined {
  const held = heldCommit(git, [sha], sending);
  if (!held.ok) return { what: `${sha.slice(0, 7)} could not be checked for keys (${held.reason})`, wayOut: WAY_OUT, unchecked: true };
  return held.value && whyHeld(held.value);
}

// Only a push that runs hooks can take it.
export function needsHooks(git: Git, sha: string): boolean {
  const held = heldCommit(git, [sha]);
  return held.ok && held.value?.why === KEPT_BY_LFS;
}
