import { createHash } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import { acquireClaimLock, readIfPresent, type ClaimLock } from "./atomic-file";
import type { ClaimChange, ClaimRequest, Reservation } from "./managed-owner";
import { payloadCommit } from "./remote";
import { validClaimSha } from "./remote-documents";
import { claimRef } from "./remote-payload";
import { claimFile, claimsDir } from "./store";

function claimOrigin(git: Git): Result<string | undefined> {
  const names = git.out(["remote"]);
  if (!names.ok) return names;
  if (!names.value) return { ok: true, value: undefined };
  const remotes = names.value.split("\n");
  if (!remotes.includes("origin")) return { ok: false, reason: "no origin among configured remotes" };
  const fetch = git.run(["remote", "get-url", "--all", "origin"]);
  const push = git.run(["remote", "get-url", "--push", "--all", "origin"]);
  const url = fetch.stdout.replace(/\n$/, "");
  if (fetch.code !== 0 || push.code !== 0 || !url || url !== url.trim() || /[\r\n\0]/.test(url)
    || remotes.includes(url) || fetch.stdout !== push.stdout) {
    return { ok: false, reason: "one matching origin URL required for reads and writes" };
  }
  const redirects = git.run(["config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"]);
  if (redirects.code !== 1 || redirects.stdout || redirects.stderr) return { ok: false, reason: "cannot verify origin without URL rewrites" };
  return { ok: true, value: url };
}

function originKey(url?: string): string | undefined {
  return url && createHash("sha256").update(url).digest("hex");
}

export function claimOriginKey(git: Git): Result<string | undefined> {
  const result = claimOrigin(git);
  return result.ok ? { ok: true, value: originKey(result.value) } : result;
}

interface ClaimStore {
  git: Git;
  lock: ClaimLock;
  verifyLease(): Result<true>;
  file: string;
  ref: string;
  pair: Reservation;
  bytes?: string;
}

function safeFile(file: string): boolean {
  const dir = dirname(file);
  for (const path of [dirname(dir), dir, file]) {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry && !(path === file ? entry.isFile() : entry.isDirectory())) return false;
  }
  return true;
}

export function openClaimStore(git: Git, request: ClaimRequest, pair: Reservation, verifyLease: () => Result<true>): Result<ClaimStore> {
  const dir = claimsDir(git);
  if (!dir.ok) return dir;
  const lease = verifyLease();
  if (!lease.ok) return lease;
  const file = claimFile(dir.value, request.spec, request.phase);
  if (!safeFile(file)) return { ok: false, reason: "unsafe local claim path" };
  const bytes = readIfPresent(file);
  if (bytes === undefined ? pair.local : !pair.local || !isDeepStrictEqual(parseJson(bytes), pair.local.record)) {
    return { ok: false, reason: "local claim changed since discovery" };
  }
  const ref = claimRef(request.spec, request.phase);
  mkdirSync(dir.value, { recursive: true });
  const lock = acquireClaimLock(file, bytes);
  if (!lock) return { ok: false, reason: "local claim is locked; reconcile before continuing" };
  return { ok: true, value: { git, pair, file, bytes, ref, lock, verifyLease } };
}

function current(store: ClaimStore, sha?: string): Result<string | undefined> {
  const { git, ref, file, bytes, pair } = store;
  const origin = claimOrigin(git);
  if (!origin.ok || originKey(origin.value) !== pair.originKey) return { ok: false, reason: "claim origin changed" };
  const lease = store.verifyLease();
  if (!lease.ok) return lease;
  if (origin.value) {
    const listed = git.out(["ls-remote", "--refs", "origin", ref], NETWORK);
    if (!listed.ok || listed.value !== (sha ? `${sha}\t${ref}` : "")) {
      return { ok: false, reason: "origin claim changed or unavailable; reconcile before continuing" };
    }
  }
  const checked = claimOriginKey(git);
  const finalLease = store.verifyLease();
  if (!finalLease.ok) return finalLease;
  if (!checked.ok || checked.value !== pair.originKey || !safeFile(file) || !store.lock.current() || readIfPresent(file) !== bytes) {
    return { ok: false, reason: "claim origin or local evidence changed" };
  }
  return origin;
}

function sameMessage(git: Git, sha: string, record: Readonly<Record<string, unknown>>): boolean {
  const result = git.run(["--no-replace-objects", "cat-file", "commit", sha]);
  const separator = result.stdout.indexOf("\n\n");
  return result.code === 0 && separator > 0 && isDeepStrictEqual(parseJson(result.stdout.slice(separator + 2)), record);
}

export function publishClaim(store: ClaimStore, change: ClaimChange): Result<string | undefined> {
  const { git, ref, pair: { remote, originKey } } = store;
  if (!originKey) return { ok: true, value: undefined };
  if (remote && (!validClaimSha(remote.sha) || !sameMessage(git, remote.sha, remote.document.record))) {
    return { ok: false, reason: "unverified origin claim payload" };
  }
  const old = remote?.sha;
  if (change.kind !== "taken" && (change.kind !== "released" || !old)) return { ok: true, value: old };
  let sha: string | undefined;
  if (change.kind === "taken") {
    const lease = store.verifyLease();
    if (!lease.ok) return lease;
    const commit = payloadCommit(git, JSON.stringify(change.remote));
    if (!commit.ok || !validClaimSha(commit.value) || !sameMessage(git, commit.value, change.remote)) {
      return { ok: false, reason: "cannot prepare claim commit" };
    }
    sha = commit.value;
  }
  const origin = current(store, old);
  if (!origin.ok) return origin;
  if (!origin.value) return { ok: false, reason: "missing claim origin" };
  const run = git.run(["push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
    `--force-with-lease=${ref}:${old ?? ""}`, "--", origin.value, `${sha ?? ""}:${ref}`], NETWORK);
  if (run.code !== 0 || pushOutcome(run, ref, "refused").kind !== "pushed") {
    return { ok: false, reason: "origin claim lease refused or outcome unknown; reread before retrying" };
  }
  return { ok: true, value: sha };
}

function updateLocal({ lock, bytes, pair }: ClaimStore, change: ClaimChange, sha?: string): boolean {
  if (change.kind === "already-yours" || change.kind === "unheld") return true;
  if (change.kind === "released" || change.kind === "displaced") return bytes !== undefined && lock.change();
  if (!("local" in change)) return false;
  const text = JSON.stringify({ ...change.local, originClaimSha: sha, originKey: pair.originKey });
  return lock.change(text);
}

export function finishClaim(store: ClaimStore, change: ClaimChange, sha?: string): Result<ClaimChange["kind"]> {
  const checked = current(store, sha);
  if (!checked.ok) return checked;
  if (!updateLocal(store, change, sha)) return { ok: false, reason: "local claim changed; reconcile before continuing" };
  return { ok: true, value: change.kind };
}
