import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { crewId } from "../runtime/identity";
import type { DocumentChange, RecordHistory } from "./confirmed";
import type { RecordCommit } from "./event-rules";
import type { RecordPort } from "./ref";

type Blobs = Pick<RecordPort, "blobIdsByPath" | "readBlobs">;

// Reads commits that are already in this clone. No network.
export function gitHistory(git: Git, blobs: Blobs): RecordHistory {
  return {
    contains: (tip, commit) => git.run(["merge-base", "--is-ancestor", commit, tip]).code === 0,
    commits: (from, tip) => commitsBetween(git, from, tip),
    documents: (from, tip) => (from === undefined ? documentsAt(blobs, tip) : changesBetween(git, blobs, from, tip)),
  };
}

function commitsBetween(git: Git, from: string | undefined, tip: string): Result<RecordCommit[]> {
  const log = git.out(["-c", "core.quotePath=false", "log", "--reverse", "--first-parent", "--no-renames", "--name-only", "--format=%x1e%an%x1f%s%x1f%(trailers:key=Spec-Change,valueonly,separator=%x2C)", from === undefined ? tip : `${from}..${tip}`, "--"]);
  if (!log.ok) return log;
  return {
    ok: true,
    value: log.value.split("\x1e").slice(1).map((entry) => {
      const [head = "", ...paths] = entry.split("\n").filter(Boolean);
      const [person = "", subject = "", marker = ""] = head.split("\x1f");
      const bySession = paths.flatMap(sessionOfPath)[0];
      return { person, subject, paths, ...(bySession && { bySession }), ...(marker && { marker }) };
    }),
  };
}

function changesBetween(git: Git, blobs: Blobs, from: string, tip: string): Result<DocumentChange[]> {
  const diff = git.run(["diff-tree", "-r", "-z", "--no-renames", "--name-only", from, tip, "--"]);
  if (diff.code !== 0) return { ok: false, reason: `can't compare the board's copies: ${diff.stderr.trim()}` };
  return documentsAt(blobs, tip, diff.stdout.split("\0").filter(Boolean));
}

function documentsAt(blobs: Blobs, tip: string, only?: readonly string[]): Result<DocumentChange[]> {
  const ids = blobs.blobIdsByPath(tip);
  if (!ids.ok) return ids;
  const paths = only ?? [...ids.value.keys()];
  const versions = paths.flatMap((path) => ids.value.get(path) ?? []);
  const texts = blobs.readBlobs([...new Set(versions)]);
  if (!texts.ok) return texts;
  return { ok: true, value: paths.map((path) => {
    const version = ids.value.get(path);
    return version === undefined ? { path } : { path, version, text: texts.value.get(version) ?? "" };
  }) };
}

const SESSION = /^sessions\/(.+)\.json$/;

// A session's document is named by its key: runtime, installation and id.
export function sessionOfPath(path: string): string[] {
  const slug = SESSION.exec(path)?.[1];
  const key = slug === undefined ? undefined : parseJson(Buffer.from(slug, "base64url").toString("utf8"));
  if (!Array.isArray(key)) return [];
  const [runtime, source, id]: unknown[] = key;
  if (typeof source !== "string" || typeof id !== "string") return [];
  return runtime === "claude" || runtime === "codex" ? [crewId({ source: { runtime, key: source }, id })] : [];
}
