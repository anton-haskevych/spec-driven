import { fastForward } from "../../core/fast-forward";
import type { Git } from "../../core/git";
import type { FileChange, Tip } from "../../core/land-on-ref";
import type { PushGate } from "../../publish/push";
import { staleSpecLease } from "../../publish/lane-rejection";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { RECORD_REF } from "../../record/layout";
import { clearPublished, revisionClaims, type Target } from "../../claims/revision-claim";
import { reply, NETWORK, NOTHING_ELSE } from "../../core/remote-push";
import type { RefPush } from "../../core/land-on-ref";
import { commitChanges } from "../../publish/commit-onto";
import { blobVersion, isPlainObject } from "../../record/document";

export interface Publication {
  branch: string;
  head: string;
  remote: boolean;
  destination?: string;
}

export function destinationOf(git: Git) {
  const origin = claimOriginKey(git);
  if (!origin.ok) throw Error(origin.reason);
  return origin.value;
}

export function checkout(git: Git): Publication {
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  const destination = destinationOf(git);
  if (!branch.ok || !branch.value || !head.ok || !fullCommit(head.value)) throw Error("Cannot determine checkout");
  return { branch: branch.value, head: head.value, remote: !!destination, destination };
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
  if (remote && tipOf(git, ref) !== head) throw Error("Published branch changed, nothing written. Bring this checkout up to origin (session register does it on the default branch), then preview again");
  const commit = commitChanges(git, { kind: "at", sha: head }, files, "plan revision " + key);
  if (!commit.ok) throw Error(commit.reason);
  mayGo(commit.value);
  return { ref, commit: commit.value, paths, ...base };
}

type Stage = ReturnType<typeof stage>;

export function publish(git: Git, docs: Stage | undefined, targets: Target[], board?: { commit: string; lease: Tip }): RefPush {
  const unknown = { kind: "offline", reason: "Atomic publication unconfirmed" } as const;
  if (docs) {
    const current = checkout(git);
    if (current.branch !== docs.branch || current.head !== docs.head || current.destination !== docs.destination) throw Error("Checkout changed");
    clean(git, docs.paths);
    if (!docs.remote) return board ? unknown : { kind: "pushed" };
  }
  const claims = revisionClaims(git, targets);
  const updates = [...claims];
  if (docs) updates.push({ ref: docs.ref, sha: docs.commit, expected: docs.head });
  if (board) updates.push({ ref: RECORD_REF, sha: board.commit, expected: board.lease.kind === "at" ? board.lease.sha : "" });
  const refs = updates.map(({ sha, ref }) => sha + ":" + ref);
  const sent = git.run(["push", "--porcelain", "--atomic", ...NOTHING_ELSE, ...(docs ? [] : ["--no-verify"]),
    ...updates.map(({ ref, expected }) => "--force-with-lease=" + ref + ":" + expected), "origin", ...refs],
    { ...NETWORK, env: { ...NETWORK.env, LC_ALL: "C" } });
  if (!sent.code) {
    clearPublished(git, claims);
    return { kind: "pushed" };
  }
  if (claims.some(({ ref }) => reply(sent, ref).kind === "conflict")) return { kind: "failed", reason: "Work assigned during publication" };
  return board && staleSpecLease(sent, refs, RECORD_REF) ? { kind: "refused" } : unknown;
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

const uncertain = "plan: publication unconfirmed, preserve preview";

function publishedCommit(git: Git, base: Publication, tip: string, key: string, paths: string[], paired?: string) {
  if (paired) return fullCommit(paired) ? paired : undefined;
  const log = git.out(["--no-replace-objects", "log", "--first-parent", "--format=%H", "--fixed-strings",
    "--grep=plan revision " + key, base.head + ".." + tip, "--", ...paths]);
  return log.ok && fullCommit(log.value) ? log.value : undefined;
}

export function reconcile(git: Git, base: Publication, key: string, outputs: unknown, paired?: string) {
  const current = checkout(git);
  if (!fullCommit(base.head) || current.branch !== base.branch || current.destination !== base.destination) throw Error("Checkout changed");
  const tip = base.remote ? tipOf(git, "refs/heads/" + base.branch) : paired ?? current.head;
  if (tip === base.head) return;
  if (base.remote && !git.out(["fetch", "--no-tags", "--no-write-fetch-head", "origin", tip], NETWORK).ok) return uncertain;
  if (!Array.isArray(outputs) || !outputs.length || outputs.some(o => typeof o?.path !== "string")) return uncertain;
  const paths = outputs.map(o => o.path);
  const accepted = publishedCommit(git, base, tip, key, paths, paired);
  if (!accepted || (tip !== accepted && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", accepted, tip]).code)) return uncertain;
  const proof = git.out(["--no-replace-objects", "show", "-s", "--format=%P %s", accepted, "--"]);
  if (!proof.ok || proof.value !== base.head + " plan revision " + key || !matches(git, base.head, accepted, outputs)) return uncertain;
  let result = "plan: revision confirmed at " + accepted;
  if (tip !== accepted) {
    const later = git.run(["--no-replace-objects", "diff", "--quiet", accepted, tip, "--", ...paths]);
    if (later.code === 1) result += " · reviewed files subsequently changed";
    else if (later.code) return uncertain;
  }
  if (current.head === tip || current.head === accepted) return result;
  if (current.head !== base.head || !fastForward(git, accepted).ok) return result + " · checkout pending";
  return result;
}
