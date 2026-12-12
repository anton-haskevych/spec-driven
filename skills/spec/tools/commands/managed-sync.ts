import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../claims/atomic-file";
import { previewClaim, type ManagedClaimDeps } from "../claims/managed";
import { matchingMirror } from "../claims/managed-owner";
import { claimOriginKey, openClaimStore } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { claimRef, sameHolder } from "../claims/remote-payload";
import { gitAt, runnerName, type Git } from "../core/git";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import { handoffScope, type HandoffScope } from "../publish/managed-handoff";
import { prepareSync, syncCheckout, type SyncRequest } from "../publish/managed-sync";
import { sameSession } from "../runtime/identity";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import type { OwnershipDeps } from "./managed-ownership";

export type { SyncRequest };

interface Context {
  dir: string;
  git: Git;
  request: SyncRequest;
  claims: ManagedClaimDeps;
}

function claimDeps(deps: OwnershipDeps, verify: VerifyLease, request: SyncRequest): ManagedClaimDeps {
  return {
    get own() { return deps.own; },
    get holder() { return deps.holder; },
    runner: deps.runner,
    now: () => deps.now(),
    verifyLease() {
      const held = verify();
      if (!held.ok) return held;
      const writer = deps.verifyWriter(verify);
      return writer.ok ? verify() : writer;
    },
    async read() {
      const result = await deps.read();
      if (!result.ok) return result;
      const { worktrees, currentPath, documents, remoteDocuments, base } = result.value;
      const branch = request.expected.local?.claim.branch;
      const matching = worktrees.filter((tree) => tree.path === currentPath || tree.branch === branch);
      const tree = matching[0];
      if (matching.length !== 1 || !tree || tree.path !== currentPath || tree.branch !== branch ||
        tree.detached || tree.prunable || tree.locked || tree.head !== request.head ||
        base.branch !== request.defaultBranch || base.sha !== request.main)
        return { ok: false, reason: "checkout or default tip changed before sync" };
      const claims = [...documents, ...remoteDocuments?.map(({ document }) => document) ?? []];
      if (claims.some(({ claim }) => claim.branch === branch && (claim.spec !== request.spec || claim.phase !== request.phase)))
        return { ok: false, reason: "another reservation on the sync branch" };
      return result;
    },
  };
}

async function owner({ request, dir, claims }: Context): Promise<Result<true>> {
  const { spec, phase, expected } = request;
  const preview = await previewClaim(dir, { spec, phase, action: "release" }, claims);
  if (!preview.ok) return preview;
  const { local, remote } = preview.value;
  if (!isDeepStrictEqual(preview.value, expected) || !local || !remote || !matchingMirror(local, remote, claims.holder) ||
    !sameHolder(remote.holder, claims.holder) || !sameSession(local.claim.ref, claims.own) || local.claim.workspace !== dir)
    return { ok: false, reason: "sync requires this session's current local and origin reservation" };
  return { ok: true, value: true };
}

function current(context: Context, scope: HandoffScope, remoteHead: string, verify: VerifyLease): Result<true> {
  const { git, dir, request, claims } = context;
  const { expected, spec, phase, main, defaultBranch } = request;
  const board = scope.readBoard();
  if (!board.ok) return board;
  if (board.value) return { ok: false, reason: "pending board work blocks sync" };
  const ref = "refs/heads/" + scope.branch;
  const claim = claimRef(spec, phase);
  const refs = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD",
    remoteHead + "\t" + ref, expected.remote?.sha + "\t" + claim];
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", ref, claim], NETWORK);
  if (!listed.ok || !isDeepStrictEqual(refs.sort(), listed.value.split("\n").sort()))
    return { ok: false, reason: "origin branch, default tip or ownership changed during sync" };
  const origin = claimOriginKey(git);
  const user = runnerName(git);
  if (!origin.ok || !origin.value || origin.value !== expected.originKey || !user.ok || user.value !== claims.holder.user ||
    !syncCheckout(git, dir, request)) return { ok: false, reason: "sync checkout, actor or origin changed" };
  return verify();
}

function approvedSync(git: Git, next: string, { head, main }: SyncRequest) {
  if (!validClaimSha(next)) return false;
  const tree = git.out(["--no-replace-objects", "rev-parse", "--verify", head + "^{tree}"]);
  const commit = git.run(["--no-replace-objects", "cat-file", "commit", next]);
  if (!tree.ok || !validClaimSha(tree.value) || commit.code || commit.stderr) return false;
  const header = commit.stdout.split("\n\n", 1)[0]?.split("\n");
  return header?.[0] === "tree " + tree.value && isDeepStrictEqual(
    header.filter(line => line.startsWith("parent ")), ["parent " + head, "parent " + main]);
}

async function publish(context: Context, scope: HandoffScope, verify: VerifyLease): Promise<Result<string>> {
  const { git, request } = context;
  const prepared = prepareSync(git, request, scope.specDir);
  if (!prepared.ok) return prepared;
  const next = prepared.value;
  if (!approvedSync(git, next, request)) return { ok: false, reason: "cannot verify sync commit" };
  const fresh = await owner(context);
  if (!fresh.ok) return fresh;
  const before = current(context, scope, request.head, verify);
  if (!before.ok) return before;
  const ref = "refs/heads/" + scope.branch;
  const result = git.run(["push", "--porcelain", "--no-follow-tags", "--recurse-submodules=no",
    "--force-with-lease=" + ref + ":" + request.head, "origin", next + ":" + ref], NETWORK);
  const reconcile = "Keep the claim and reconcile " + ref + " at " + next + " before editing.";
  if (result.code || pushOutcome(result, ref, "refused").kind !== "pushed" ||
    !result.stdout.split("\n").some((line) => line.startsWith(" \t" + next + ":" + ref + "\t")))
    return { ok: false, reason: "Sync push refused or unknown. " + reconcile };
  const stillOwned = await owner(context);
  if (!stillOwned.ok) return { ok: false, reason: stillOwned.reason + ". " + reconcile };
  const after = current(context, scope, next, verify);
  if (!after.ok) return { ok: false, reason: after.reason + ". " + reconcile };
  const moved = git.out(["update-ref", "--no-deref", ref, next, request.head]);
  if (!moved.ok) return { ok: false, reason: "Published sync but local checkout changed. " + reconcile };
  const final = current({ ...context, request: { ...request, head: next } }, scope, next, verify);
  return final.ok ? prepared : { ok: false, reason: final.reason + ". " + reconcile };
}

async function sync(context: Context): Promise<Result<string>> {
  const { git, dir, request, claims } = context;
  const { spec, phase, expected, head, main, docs, note, defaultBranch } = request;
  const initial = await owner(context);
  if (!initial.ok) return initial;
  if (docs !== "main" || !note?.trim() || !validClaimSha(main) || !validClaimSha(head) ||
    !git.out(["check-ref-format", "refs/heads/" + defaultBranch]).ok || !syncCheckout(git, dir, request))
    return { ok: false, reason: "sync requires a clean published docs-main checkout and phase note" };
  const store = openClaimStore(git, { action: "release", spec, phase, expected }, expected, claims.verifyLease);
  if (!store.ok) return store;
  const { lock, file, bytes } = store.value;
  try {
    const scope = handoffScope(git, dir, request, new Date(claims.now()));
    if (!scope.ok) return scope;
    return await publish(context, scope.value, () => {
      const writer = claims.verifyLease();
      if (!writer.ok) return writer;
      return lock.current() && readIfPresent(file) === bytes && expected.local && expected.remote &&
        sameSession(expected.local.claim.ref, claims.own) && sameHolder(expected.remote.holder, claims.holder)
        ? writer : { ok: false, reason: "sync claim changed" };
    });
  } finally {
    lock.release();
  }
}

export async function managedSync(dir: string, input: SyncRequest, deps: OwnershipDeps): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    return await withWorkspaceLease(dir, deps.runner, (verify) =>
      sync({ dir, request, git: gitAt(dir, deps.runner), claims: claimDeps(deps, verify, request) }));
  } catch {
    return { ok: false, reason: "sync interrupted, reconcile ownership and local and origin tips before editing" };
  }
}
