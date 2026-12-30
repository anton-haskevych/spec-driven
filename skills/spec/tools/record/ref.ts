import { FETCH_COMMITS, networkGit } from "../core/remote-git";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import type { RefPort, Tip, TipRead } from "../core/land-on-ref";
import { leasePushRun, NETWORK, pushOutcome, REMOTE_TIMEOUT_MS } from "../core/remote-push";
import { ranOutOfTime } from "../core/run";
import { directTip, moveTracking, UNSAFE_TRACKING } from "../core/tracking-ref";
import type { Result } from "../core/result";
import { commitChanges } from "../publish/commit-onto";
import { confirmWrite } from "./confirm-write";
import { RECORD_REF, RECORD_TRACKING_REF } from "./layout";

export interface RecordPort extends RefPort {
  retryPause?(ms: number): Promise<void>;
  // A write landed as this tip. It began at `began`.
  landed?(tip: string, began: number): void;
  blobIdsByPath(tip: string): Result<Map<string, string>>;
  readBlob(version: string): Result<string>;
  readBlobs(versions: readonly string[]): Result<Map<string, string>>;
}

const LS_REMOTE_NO_MATCH = 2;

export function gitRecordPort(raw: Git): RecordPort | undefined {
  const git: Git = {
    run: (args, opts) => raw.run(args, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1" } }),
    out: (args, opts) => raw.out(args, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1" } }),
  };
  const origin = git.out(["remote", "get-url", "origin"]);
  if (!origin.ok) return undefined;
  const sameDestination = () => {
    const fetch = git.out(["remote", "get-url", "--all", "origin"]);
    const push = git.out(["remote", "get-url", "--push", "--all", "origin"]);
    return fetch.ok && push.ok && fetch.value === origin.value && push.value === origin.value;
  };
  const blobs: Pick<RecordPort, "blobIdsByPath" | "readBlobs"> = { blobIdsByPath: (tip) => listBlobIds(git, tip), readBlobs: (versions) => readBlobBatch(git, versions) };
  return {
    ...blobs,
    landed: (tip, began) => confirmWrite(git, blobs, tip, began),
    fetchTip: () => fetchRecordTip(git),
    commit: (base, changes, message) => sameDestination() ? commitChanges(git, base, changes, message)
      : { ok: false, reason: "cannot verify the original board destination" },
    push: (commit, lease) => {
      if (!sameDestination()) return { kind: "offline", reason: "cannot verify the original board destination" };
      const result = leasePushRun(git, RECORD_REF, lease.kind === "at" ? lease.sha : "", `${commit}:${RECORD_REF}`, origin.value);
      // Git can report "=" before checking the lease when two writers produce the same commit.
      const pushed = pushOutcome(result, RECORD_REF, "refused");
      if (pushed.kind === "pushed") moveTracking(git, RECORD_TRACKING_REF, lease, { kind: "at", sha: commit });
      return pushed;
    },
    readBlob: (version) => {
      const read = git.run(["cat-file", "blob", version]);
      return read.code === 0 ? { ok: true, value: read.stdout } : { ok: false, reason: `can't read record blob ${version}: ${read.stderr.trim()}` };
    },
  };
}

export const directRecordTip = (git: Git): Tip | undefined => directTip(git, RECORD_TRACKING_REF);

export const FIRST_HISTORY_MS = 30_000;

export function hasBoardCommit(git: Git, sha: string): boolean {
  const type = git.out(["cat-file", "-t", sha], { env: { GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" } });
  return type.ok && type.value === "commit";
}

// Only a reader can use an advertised commit without its objects. Writers never pass a shared tip.
export function fetchRecordTip(git: Git, timeoutMs?: number, shared?: string): TipRead {
  const before = directRecordTip(git);
  if (!before) return UNSAFE_TRACKING;
  const network = { ...NETWORK, timeoutMs: timeoutMs ?? REMOTE_TIMEOUT_MS };
  const listed = networkGit(git).run(["ls-remote", "--refs", "--exit-code", "origin", RECORD_REF], network);
  if (listed.code === LS_REMOTE_NO_MATCH && !listed.stdout) return moveTracking(git, RECORD_TRACKING_REF, before, { kind: "absent" });
  if (listed.code) return { kind: "offline", reason: listed.stderr.trim() || `git ls-remote exit ${listed.code}` };
  const [sha] = listed.stdout.split("\t");
  if (!sha || !validClaimSha(sha) || listed.stdout !== sha + "\t" + RECORD_REF + "\n")
    return { kind: "failed", reason: "ambiguous origin board advertisement" };
  if (sha === shared) return { kind: "at", sha };
  if (!hasBoardCommit(git, sha)) {
    const transfer = before.kind === "absent" && timeoutMs === undefined ? { ...network, timeoutMs: FIRST_HISTORY_MS } : network;
    const fetched = networkGit(git).run([...FETCH_COMMITS, "origin", sha], transfer);
    if (ranOutOfTime(fetched)) return { kind: "offline", reason: fetched.stderr };
    if (fetched.code) return { kind: "failed", reason: fetched.stderr.trim() || `git fetch exit ${fetched.code}` };
    if (!hasBoardCommit(git, sha)) return { kind: "failed", reason: "cannot verify origin board commit" };
  }
  return moveTracking(git, RECORD_TRACKING_REF, before, { kind: "at", sha });
}

function listBlobIds(git: Git, tip: string): Result<Map<string, string>> {
  const listed = git.run(["ls-tree", "-r", "-z", "--full-tree", tip]);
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
export function readBlobBatch(git: Git, versions: readonly string[], env?: Record<string, string>): Result<Map<string, string>> {
  const texts = new Map<string, string>();
  if (versions.length === 0) return { ok: true, value: texts };
  const read = git.run(["cat-file", "--batch"], { stdin: `${versions.join("\n")}\n`, env });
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
