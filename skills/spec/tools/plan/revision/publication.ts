import { fastForward } from "../../core/fast-forward";
import type { Git } from "../../core/git";
import type { FileChange, Tip } from "../../core/land-on-ref";
import type { PushGate } from "../../publish/push";
import { staleSpecLease } from "../../publish/lane-rejection";
import { NETWORK, type PushOutcome } from "../../core/remote-push";
import { fullCommit } from "../../core/commit";
import { RECORD_REF } from "../../record/layout";
import type { RecordPort } from "../../record/ref";
import { commitChanges } from "../../publish/commit-onto";
import { blobVersion, isPlainObject } from "../../record/document";

export interface Publication {
  branch: string;
  head: string;
  remote: boolean;
}

export function checkout(git: Git): Publication {
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  const remotes = git.out(["remote"]);
  if (!branch.ok || !branch.value || !head.ok || !fullCommit(head.value) || !remotes.ok) throw Error("Cannot determine checkout");
  return { branch: branch.value, head: head.value, remote: remotes.value.split("\n").includes("origin") };
}

function tipOf(git: Git, ref: string) {
  const result = git.out(["ls-remote", "--refs", "origin", ref], NETWORK);
  const [sha, target] = result.ok ? result.value.split("\t") : [];
  if (!sha || !fullCommit(sha) || target !== ref) throw Error("Cannot confirm publication on " + ref);
  return sha;
}

function clean(git: Git, paths: string[]) {
  const status = git.out(["--literal-pathspecs", "status", "--porcelain", "-z", "--untracked-files=all", "--", ...paths]);
  if (!status.ok || status.value) throw Error("Conflicting file or staged change");
}

export function stage(git: Git, base: Publication, files: FileChange[], key: string, gate: PushGate) {
  const { branch, head, remote } = checkout(git), mayGo = (leaving?: string) => {
    const hold = remote && gate(branch, leaving);
    if (hold) throw Error(hold.reason);
  };
  mayGo();
  if (branch !== base.branch || head !== base.head || remote !== base.remote) throw Error("Checkout changed");
  const paths = files.map(f => f.path);
  if (!paths.length || paths.some(path => !/^(?:[^/]+\/)?docs\/specs\/[\w.-]+\//.test(path))) throw Error("Unsafe revision scope");
  clean(git, paths);
  const ref = "refs/heads/" + branch;
  if (remote && tipOf(git, ref) !== head) throw Error("Published branch changed, nothing written. Bring this checkout up to origin (session register does it on the default branch), then preview again");
  const commit = commitChanges(git, { kind: "at", sha: head }, files, "plan revision " + key);
  if (!commit.ok) throw Error(commit.reason);
  mayGo(commit.value);
  return { ref, commit: commit.value, paths, ...base };
}

type Stage = ReturnType<typeof stage>;

export function publish(git: Git, docs: Stage, board?: { commit: string; lease: Tip }): PushOutcome {
  const { head, ref, commit, paths } = docs;
  clean(git, paths);
  const unknown = { kind: "offline", reason: "Atomic publication unconfirmed" } as const;
  if (!docs.remote) return board ? unknown : { kind: "pushed" };
  const pinned = board ? ["--force-with-lease=" + RECORD_REF + ":" + (board.lease.kind === "at" ? board.lease.sha : "")] : [];
  const refs = [commit + ":" + ref, ...(board ? [board.commit + ":" + RECORD_REF] : [])];
  const sent = git.run(["push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no",
    "--force-with-lease=" + ref + ":" + head, ...pinned, "origin", ...refs],
    { ...NETWORK, env: { ...NETWORK.env, LC_ALL: "C" } });
  if (sent.code === 0) return { kind: "pushed" };
  // Rebuild only after a definite board-only lease loss. A moved document
  // branch or an ambiguous reply still requires reconciliation.
  return board && staleSpecLease(sent, refs, RECORD_REF) ? { kind: "refused" } : unknown;
}

export function atomicPort(port: RecordPort, git: Git, docs: Stage): RecordPort {
  return { ...port, push: (commit, lease) => publish(git, docs, { commit, lease }) };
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

export function reconcile(git: Git, base: Publication, key: string, outputs: unknown, localCommit?: string) {
  const current = checkout(git);
  if (current.branch !== base.branch || current.remote !== base.remote) throw Error("Checkout changed");
  const tip = base.remote ? tipOf(git, "refs/heads/" + base.branch) : localCommit ?? current.head;
  if (tip === base.head) return;
  if (base.remote && !git.out(["fetch", "--no-tags", "--no-write-fetch-head", "origin", tip], NETWORK).ok)
    return "plan: publication unconfirmed, preserve preview";
  const proof = git.out(["--no-replace-objects", "show", "-s", "--format=%P %s", tip, "--"]);
  if (!proof.ok || proof.value !== base.head + " plan revision " + key || !matches(git, base.head, tip, outputs))
    return "plan: branch changed, reconcile the preview";
  if (current.head === tip) return "plan: revision confirmed at " + tip;
  if (current.head !== base.head || !fastForward(git, tip).ok) return "plan: revision " + tip + " checkout pending";
  return "plan: revision confirmed at " + tip;
}
