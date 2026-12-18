import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import type { FileChange, RefPort, Tip, TipRead } from "../core/land-on-ref";
import { leasePushRun, NETWORK, pushOutcome, REMOTE_TIMEOUT_MS } from "../core/remote-push";
import { ranOutOfTime } from "../core/run";
import type { Result } from "../core/result";
import { commitOnto } from "../publish/commit-onto";
import { RECORD_REF, RECORD_TRACKING_REF } from "./layout";

export interface RecordPort extends RefPort {
  retryPause?(ms: number): Promise<void>;
  includesAttempt?(tip: string, commit: string, trailer: string): Result<boolean>;
  blobIdsByPath(tip: string): Result<Map<string, string>>;
  readBlob(version: string): Result<string>;
  readBlobs(versions: readonly string[]): Result<Map<string, string>>;
}

const LS_REMOTE_NO_MATCH = 2;
const REF_LOCKED = /cannot lock ref|unable to create '[^']*\.lock'|unable to update local ref/i;
const REMOVE_PATH = `0 ${"0".repeat(40)}`;

export function gitRecordPort(raw: Git): RecordPort | undefined {
  const git: Git = {
    run: (args, opts) => raw.run(args, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1" } }),
    out: (args, opts) => raw.out(args, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1" } }),
  };
  if (!git.out(["remote", "get-url", "origin"]).ok) return undefined;
  return {
    includesAttempt: (tip, commit, trailer) => includesAttempt(git, tip, commit, trailer),
    fetchTip: () => fetchRecordTip(git),
    commit: (base, changes, message) => commitChanges(git, base, changes, message),
    push: (commit, lease) => {
      const result = leasePushRun(git, RECORD_REF, lease.kind === "at" ? lease.sha : "", `${commit}:${RECORD_REF}`);
      // Git can report "=" before checking the lease when two writers produce the same commit.
      const pushed = pushOutcome(result, RECORD_REF, "refused");
      if (pushed.kind === "pushed") moveTracking(git, lease, { kind: "at", sha: commit });
      return pushed;
    },
    blobIdsByPath: (tip) => listBlobIds(git, tip),
    readBlob: (version) => {
      const read = git.run(["cat-file", "blob", version]);
      return read.code === 0 ? { ok: true, value: read.stdout } : { ok: false, reason: `can't read record blob ${version}: ${read.stderr.trim()}` };
    },
    readBlobs: (versions) => readBlobBatch(git, versions),
  };
}

function includesAttempt(git: Git, tip: string, commit: string, trailer: string): Result<boolean> {
  const message = git.out(["--no-replace-objects", "show", "-s", "--format=%B", commit, "--"]);
  const unknown = { ok: false, reason: "cannot verify previous record push" } as const;
  if (!message.ok || !message.value.endsWith("\n\n" + trailer)) return unknown;
  const ancestry = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip]);
  if (ancestry.code === 0) return { ok: true, value: true };
  const shallow = git.out(["rev-parse", "--is-shallow-repository"]);
  return ancestry.code === 1 && shallow.ok && shallow.value === "false" ? { ok: true, value: false } : unknown;
}

const unsafe = { kind: "failed", reason: "cannot verify the direct board tracking ref" } as const;

export function directRecordTip(git: Git): Tip | undefined {
  // for-each-ref alone omits dangling symbolic refs.
  const symbolic = git.run(["symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF]);
  if (symbolic.code !== 1 || symbolic.stdout || symbolic.stderr) return;
  const listed = git.run(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF]);
  if (listed.code || listed.stderr) return;
  if (!listed.stdout) return { kind: "absent" };
  const [, sha] = listed.stdout.split("\t");
  if (sha && validClaimSha(sha) && listed.stdout === RECORD_TRACKING_REF + "\t" + sha + "\t\n")
    return { kind: "at", sha };
}

function moveTracking(git: Git, before: Tip, after: Tip): TipRead {
  const current = directRecordTip(git);
  if (!current) return unsafe;
  const old = before.kind === "at" ? before.sha : "";
  if ((current.kind === "at" ? current.sha : "") !== old) return { kind: "busy", reason: "board tracking ref changed" };
  if (after.kind === "absent" && !old) return after;
  const change = after.kind === "at" ? [RECORD_TRACKING_REF, after.sha, old] : ["-d", RECORD_TRACKING_REF, old];
  const result = git.run(["update-ref", "--no-deref", ...change]);
  if (!result.code) return after;
  return { kind: REF_LOCKED.test(result.stderr) ? "busy" : "failed", reason: result.stderr.trim() || unsafe.reason };
}

export function fetchRecordTip(git: Git, timeoutMs = REMOTE_TIMEOUT_MS): TipRead {
  const before = directRecordTip(git);
  if (!before) return unsafe;
  const network = { ...NETWORK, timeoutMs };
  const fetched = git.run(["fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags",
    "--no-recurse-submodules", "--no-auto-maintenance", "origin", RECORD_REF], network);
  if (ranOutOfTime(fetched)) return { kind: "offline", reason: fetched.stderr };
  const listed = git.run(["ls-remote", "--refs", "--exit-code", "origin", RECORD_REF], network);
  if (listed.code === LS_REMOTE_NO_MATCH && !listed.stdout) return moveTracking(git, before, { kind: "absent" });
  if (listed.code) return { kind: "offline", reason: listed.stderr.trim() || `git ls-remote exit ${listed.code}` };
  if (fetched.code) return { kind: "failed", reason: fetched.stderr.trim() || `git fetch exit ${fetched.code}` };
  const [sha] = listed.stdout.split("\t");
  if (!sha || !validClaimSha(sha) || listed.stdout !== sha + "\t" + RECORD_REF + "\n")
    return { kind: "failed", reason: "ambiguous origin board advertisement" };
  const type = git.out(["cat-file", "-t", sha], { env: { GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" } });
  if (!type.ok || type.value !== "commit") return { kind: "failed", reason: "cannot verify origin board commit" };
  return moveTracking(git, before, { kind: "at", sha });
}

export function commitChanges(git: Git, base: Tip, changes: readonly FileChange[], message: string): Result<string> {
  const written = changes.flatMap((change) => (change.text === undefined ? [] : [change.text]));
  const blobs = writeBlobs(git, written);
  if (!blobs.ok) return blobs;
  let next = 0;
  const entries = changes.map((change) => (change.text === undefined ? `${REMOVE_PATH}\t${change.path}\0` : `100644 blob ${blobs.value[next++]}\t${change.path}\0`));
  return commitOnto(git, base.kind === "at" ? base.sha : undefined, entries.join(""), message);
}

// One git call for every blob: a board loaded from a file writes hundreds, and a spawn each took seconds.
function writeBlobs(git: Git, texts: readonly string[]): Result<string[]> {
  if (texts.length === 0) return { ok: true, value: [] };
  const dir = mkdtempSync(join(tmpdir(), "spec-record-blobs-"));
  try {
    const paths = texts.map((text, index) => {
      const path = join(dir, String(index));
      writeFileSync(path, text);
      return path;
    });
    const hashed = git.out(["hash-object", "-w", "--stdin-paths"], { stdin: `${paths.join("\n")}\n` });
    if (!hashed.ok) return hashed;
    const ids = hashed.value.split("\n").filter(Boolean);
    return ids.length === texts.length ? { ok: true, value: ids } : { ok: false, reason: `git hash-object wrote ${ids.length} of ${texts.length} blobs` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function listBlobIds(git: Git, tip: string): Result<Map<string, string>> {
  const listed = git.run(["ls-tree", "-r", "-z", tip]);
  if (listed.code !== 0) return { ok: false, reason: `can't list the record at ${tip.slice(0, 7)}: ${listed.stderr.trim()}` };
  const versions = new Map<string, string>();
  for (const entry of listed.stdout.split("\0")) {
    const [meta, path] = entry.split("\t");
    const blob = meta?.split(" ")[2];
    if (path && blob) versions.set(path, blob);
  }
  return { ok: true, value: versions };
}

// One spawn for every document: `<id> blob <bytes>\n<content>\n` per blob, sizes in bytes, not characters.
function readBlobBatch(git: Git, versions: readonly string[]): Result<Map<string, string>> {
  const texts = new Map<string, string>();
  if (versions.length === 0) return { ok: true, value: texts };
  const read = git.run(["cat-file", "--batch"], { stdin: `${versions.join("\n")}\n` });
  if (read.code !== 0) return { ok: false, reason: `can't read the record's documents: ${read.stderr.trim()}` };
  const bytes = Buffer.from(read.stdout, "utf8");
  let at = 0;
  for (const version of versions) {
    const headerEnd = bytes.indexOf(0x0a, at);
    const [id, type, size] = bytes.subarray(at, headerEnd).toString("utf8").split(" ");
    if (id !== version || type !== "blob" || size === undefined) return { ok: false, reason: `record blob ${version} is missing` };
    const start = headerEnd + 1;
    const end = start + Number(size);
    texts.set(version, bytes.subarray(start, end).toString("utf8"));
    at = end + 1;
  }
  return { ok: true, value: texts };
}
