import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import { RECORD_REF } from "../record/layout";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import { acquireClaimLock, readIfPresent, type ClaimLock } from "./atomic-file";
import { matchingMirror, type ClaimChange, type ClaimRequest, type Reservation } from "./managed-owner";
import { payloadCommit } from "./remote";
import { validClaimSha } from "./remote-documents";
import { claimRef } from "./remote-payload";
import { claimFile, claimsDir } from "./store";
import { pendingTakeover, retireTakeover, saveTakeover } from "./takeover-recovery";

interface Origin {
  destination: string;
  key: string;
}

const uncertain = { ok: false, reason: "cannot verify claim origin destination" } as const;

function pinned(destination: string, identity = destination): Result<Origin> {
  return { ok: true, value: { destination, key: createHash("sha256").update(identity).digest("hex") } };
}

function localOrigin(git: Git, url: string): Result<Origin> {
  const file = url.startsWith("file:///");
  let path = file ? fileURLToPath(url) : url;
  if (file && pathToFileURL(path).href !== url) return uncertain;
  if (!isAbsolute(path)) {
    if (/^[~-]/.test(path)) return uncertain;
    const root = git.run(["rev-parse", "--show-toplevel"]);
    const cwd = root.stdout.replace(/\n$/, "");
    if (root.code !== 0 || !isAbsolute(cwd) || /[\r\n\0]/.test(cwd)) return uncertain;
    // join() would collapse ".." before resolving intermediate symlinks.
    path = cwd + "/" + path;
  }
  const physical = realpathSync.native(path);
  const dir = lstatSync(physical, { bigint: true });
  if (!dir.isDirectory() || !lstatSync(join(physical, "HEAD")).isFile()
    || !["refs", "objects"].every((name) => lstatSync(join(physical, name)).isDirectory())
    || [".git", "commondir"].some((name) => lstatSync(join(physical, name), { throwIfNoEntry: false }))) return uncertain;
  const destination = file ? pathToFileURL(physical).href : physical;
  return pinned(destination, JSON.stringify([destination, String(dir.dev), String(dir.ino)]));
}

const SSH_SHORTHAND = /^(?:[\w.-]+@)?(?:[\w.-]+|\[[\da-f:]+\]):[^:]/i;

function resolveOrigin(git: Git, url: string): Result<Origin> {
  try {
    if (/^(?:https?|git|ssh):\/\//.test(url)) {
      const parsed = new URL(url);
      if (!parsed.hostname || parsed.password || parsed.search || parsed.hash || (parsed.protocol !== "ssh:" && parsed.username)) return uncertain;
      return pinned(url);
    }
    if (url.startsWith("file:///") || !/^[^/]*:/.test(url)) return localOrigin(git, url);
    return !/^file:/i.test(url) && !url.includes("://") && SSH_SHORTHAND.test(url) ? pinned(url) : uncertain;
  } catch {
    return uncertain;
  }
}

export function claimOrigin(git: Git): Result<Origin | undefined> {
  const names = git.run(["remote"]);
  if (names.code !== 0) return uncertain;
  if (!names.stdout) return { ok: true, value: undefined };
  const remotes = names.stdout.trim().split("\n");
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
  const resolved = resolveOrigin(git, url);
  return resolved.ok && remotes.includes(resolved.value.destination) ? uncertain : resolved;
}

export function claimOriginKey(git: Git): Result<string | undefined> {
  const result = claimOrigin(git);
  return result.ok ? { ok: true, value: result.value?.key } : result;
}

interface ClaimStore {
  git: Git;
  lock: ClaimLock;
  verifyLease(): Result<true>;
  file: string;
  ref: string;
  pair: Reservation;
  bytes?: string;
  head?: string;
}

function safeFile(file: string): boolean {
  const dir = dirname(file);
  for (const path of [dirname(dir), dir, file]) {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry && !(path === file ? entry.isFile() : entry.isDirectory())) return false;
  }
  return true;
}

export function openClaimStore(git: Git, request: ClaimRequest, pair: Reservation, verifyLease: () => Result<true>, head?: string): Result<ClaimStore> {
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
  return { ok: true, value: { git, pair, file, bytes, ref, lock, verifyLease, head } };
}

function current(store: ClaimStore, sha?: string): Result<string | undefined> {
  const { git, ref, file, bytes, pair } = store;
  const origin = claimOrigin(git);
  if (!origin.ok || origin.value?.key !== pair.originKey) return { ok: false, reason: "claim origin changed" };
  const lease = store.verifyLease();
  if (!lease.ok) return lease;
  if (origin.value) {
    const listed = git.out(["ls-remote", "--refs", "--", origin.value.destination, ref], NETWORK);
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
  return { ok: true, value: origin.value?.destination };
}

export function sameMessage(git: Git, sha: string, record: Readonly<Record<string, unknown>>): boolean {
  const result = git.run(["--no-replace-objects", "cat-file", "commit", sha]);
  const separator = result.stdout.indexOf("\n\n");
  return result.code === 0 && separator > 0 && isDeepStrictEqual(parseJson(result.stdout.slice(separator + 2)), record);
}

type HandoffUpdate = { end?: { before: string; after: string } };

export function publishClaim(
  store: ClaimStore, change: ClaimChange, beforeRelease?: (mirror: string) => Result<true | HandoffUpdate>,
): Result<string | undefined> {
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
  let end: HandoffUpdate["end"];
  if (change.kind === "released" && beforeRelease) {
    if (store.bytes === undefined) return { ok: false, reason: "missing local mirror" };
    const saved = beforeRelease(store.bytes);
    if (!saved.ok) return saved;
    if (saved.value !== true) {
      end = saved.value.end;
      const guard = store.verifyLease();
      if (!guard.ok) return guard;
    }
  }
  if (sha && remote && store.pair.local && matchingMirror(store.pair.local, remote, remote.holder)) {
    if (!store.bytes || !store.head) return { ok: false, reason: "missing takeover evidence" };
    const saved = saveTakeover(store.file, sha, store.bytes, store.head);
    if (!saved.ok) return saved;
  }
  const run = git.run(["push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
    ...(end ? ["--atomic", "--force-with-lease=" + RECORD_REF + ":" + end.before] : []),
    `--force-with-lease=${ref}:${old ?? ""}`, "--", origin.value, `${sha ?? ""}:${ref}`,
    ...(end ? [end.after + ":" + RECORD_REF] : [])], NETWORK);
  if (run.code !== 0 || pushOutcome(run, ref, "refused").kind !== "pushed"
    || (end && pushOutcome(run, RECORD_REF, "refused").kind !== "pushed")) {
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
  const { git, pair, file, bytes, head } = store;
  if (change.kind === "recovered") {
    if (!head) return { ok: false, reason: "missing recovery context" };
    const branch = git.run(["symbolic-ref", "-q", "HEAD"]);
    const matches = change.local.branch ? branch.code === 0 && branch.stdout.trim() === "refs/heads/" + change.local.branch : branch.code === 1;
    if (!matches) return { ok: false, reason: "reservation branch changed" };
    const held = store.verifyLease();
    if (!held.ok) return held;
    const pending = pendingTakeover(git, pair, head);
    if (!pending.ok || pending.value !== !!pair.local) return { ok: false, reason: "takeover evidence changed" };
    const latest = git.run(["--no-replace-objects", "rev-parse", "--verify", "HEAD^{commit}"]);
    if (latest.code !== 0 || latest.stderr || latest.stdout !== head + "\n") {
      return { ok: false, reason: "reservation HEAD changed or unavailable; preserve the local mirror" };
    }
  }
  if (!updateLocal(store, change, sha)) return { ok: false, reason: "local claim changed; reconcile before continuing" };
  if ((change.kind === "taken" || change.kind === "recovered") && sha && bytes && head) {
    retireTakeover(file, sha, bytes, head);
  }
  return { ok: true, value: change.kind };
}
