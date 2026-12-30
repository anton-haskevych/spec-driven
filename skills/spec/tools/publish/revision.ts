import { fastForward } from "../core/fast-forward";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import type { FileChange, Tip } from "../core/land-on-ref";
import type { PushGate } from "./push";
import { pushTogether } from "./atomic-push";
import { checkout, type Publication } from "./revision-checkout";
import { advertised } from "./save-send";
import { fullCommit } from "../core/commit";
import { RECORD_REF } from "../record/layout";
import { NETWORK } from "../core/remote-push";
import type { RefPush } from "../core/land-on-ref";
import { commitChanges } from "./commit-onto";
import { blobVersion, isPlainObject } from "../record/document";

function clean(git: Git, paths: string[]) {
  const status = git.out(["--literal-pathspecs", "status", "--porcelain", "-z", "--untracked-files=all", "--", ...paths]);
  if (!status.ok || status.value) throw Error("Conflicting file or staged change");
}

export function stage(git: Git, base: Publication, files: FileChange[], key: string, gate: PushGate) {
  const { branch, head, remote, destination } = checkout(git), mayGo = (leaving?: string) => {
    const hold = remote && gate(branch, leaving);
    if (hold) throw Error(hold.reason);
  };
  mayGo();
  if (branch !== base.branch || head !== base.head || remote !== base.remote || destination !== base.destination) throw Error("Checkout changed");
  const paths = files.map(f => f.path);
  if (!paths.length || paths.some(path => !/^(?:[^/]+\/)?docs\/specs\/[\w.-]+\//.test(path))) throw Error("Unsafe revision scope");
  clean(git, paths);
  const ref = "refs/heads/" + branch;
  if (remote && advertised(git, branch) !== head) throw Error("Published branch changed, nothing written. Bring this checkout up to origin (session register does it on the default branch), then preview again");
  const commit = commitChanges(git, { kind: "at", sha: head }, files, "plan revision " + key);
  if (!commit.ok) throw Error(commit.reason);
  mayGo(commit.value);
  return { ref, commit: commit.value, paths, ...base };
}

type Stage = ReturnType<typeof stage>;

export function publish(git: Git, docs: Stage, board?: { commit: string; lease: Tip }): RefPush {
  const unknown = { kind: "offline", reason: "Atomic publication unconfirmed" } as const;
  const current = checkout(git);
  if (current.branch !== docs.branch || current.head !== docs.head || current.destination !== docs.destination) throw Error("Checkout changed");
  clean(git, docs.paths);
  if (!docs.remote) return board ? unknown : { kind: "pushed" };
  const updates = [{ ref: docs.ref, sha: docs.commit, expected: docs.head }];
  if (board) updates.push({ ref: RECORD_REF, sha: board.commit, expected: board.lease.kind === "at" ? board.lease.sha : "" });
  return pushTogether(git, updates, RECORD_REF, { hooks: true, uncertain: unknown.reason });
}

function matches(git: Git, head: string, tip: string, outputs: unknown) {
  if (!Array.isArray(outputs) || !outputs.length || !fullCommit(head)) return false;
  const result = git.run(["--no-replace-objects", "diff-tree", "-r", "--no-renames", "--name-only", "-z", head, tip, "--"]);
  const allowed = new Set(outputs.map(f => f?.path));
  if (result.code || result.stdout.split("\0").some(path => path && !allowed.has(path))) return false;
  return outputs.every(f => {
    if (!isPlainObject(f) || typeof f.path !== "string") return false;
    const blob = git.run(["--no-replace-objects", "cat-file", "blob", tip + ":" + f.path]);
    return !blob.code && blobVersion(blob.stdout) === f.hash;
  });
}

// `saved`: the change goes its way or is there already, so whoever works there has to know.
export interface Saved { saved: boolean; line: string }

const uncertain: Saved = { saved: false, line: "plan: publication unconfirmed, preserve preview" };

function publishedCommit(git: Git, base: Publication, tip: string, key: string, paths: string[], paired?: string) {
  if (paired) return fullCommit(paired) ? paired : undefined;
  const log = git.out(["--no-replace-objects", "log", "--first-parent", "--format=%H", "--fixed-strings",
    "--grep=plan revision " + key, base.head + ".." + tip, "--", ...paths]);
  return log.ok && fullCommit(log.value) ? log.value : undefined;
}

export function reconcile(git: Git, base: Publication, key: string, outputs: unknown, paired?: string): Saved | undefined {
  const current = checkout(git);
  if (!fullCommit(base.head) || current.branch !== base.branch || current.destination !== base.destination) throw Error("Checkout changed");
  const tip = base.remote ? advertised(git, base.branch) : paired ?? current.head;
  if (!tip) return uncertain;
  if (tip === base.head) return;
  if (base.remote && !networkGit(git).out(["fetch", "--no-tags", "--no-write-fetch-head", "origin", tip], NETWORK).ok) return uncertain;
  if (!Array.isArray(outputs) || !outputs.length || outputs.some(o => typeof o?.path !== "string")) return uncertain;
  const paths = outputs.map(o => o.path);
  const accepted = publishedCommit(git, base, tip, key, paths, paired);
  if (!accepted || (tip !== accepted && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", accepted, tip]).code)) return uncertain;
  const proof = git.out(["--no-replace-objects", "show", "-s", "--format=%P %s", accepted, "--"]);
  if (!proof.ok || proof.value !== base.head + " plan revision " + key || !matches(git, base.head, accepted, outputs)) return uncertain;
  const confirmed = (line: string): Saved => ({ saved: true, line });
  let result = "plan: revision confirmed at " + accepted;
  if (tip !== accepted) {
    const later = git.run(["--no-replace-objects", "diff", "--quiet", accepted, tip, "--", ...paths]);
    if (later.code === 1) result += " · reviewed files subsequently changed";
    else if (later.code) return uncertain;
  }
  if (current.head === tip || current.head === accepted) return confirmed(result);
  if (current.head !== base.head || !fastForward(git, accepted).ok) return confirmed(result + " · checkout pending");
  return confirmed(result);
}
