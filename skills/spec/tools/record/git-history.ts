import { hasCommit } from "../core/local-commits";
import { IMPORT_TRAILERS, readTold, TOLD_TRAILER } from "./event-rules";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { bringCommit } from "../core/bring-commit";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { crewId } from "../runtime/identity";
import type { DocumentChange, DocumentVersion, RecordHistory } from "./confirmed";
import type { RecordCommit } from "./event-rules";
import type { RecordPort } from "./ref";

type Blobs = Pick<RecordPort, "blobIdsByPath" | "readBlobs">;

// Reads commits that are already in this clone. No network.
export function gitHistory(git: Git, blobs: Blobs): RecordHistory {
  return {
    contains: (tip, commit) => git.run(["merge-base", "--is-ancestor", commit, tip]).code === 0,
    commits: (from, tip) => commitsBetween(git, from, tip),
    documents: (from, tip) => (from === undefined ? documentsAt(blobs, tip) : changesBetween(git, blobs, from, tip)),
    versions: (path, from, tip) => versionsOf(git, blobs, path, { from, tip }),
  };
}

const MARKER = "%(trailers:key=Spec-Change,valueonly,separator=%x2C)";
const TOLD = `%(trailers:key=${TOLD_TRAILER},valueonly,separator=%x1d)`;

function versionsOf(git: Git, blobs: Blobs, path: string, { from, tip }: { from: string; tip: string }): Result<DocumentVersion[] | "replaced"> {
  if (!bringCommit(git, tip)) return { ok: false, reason: "the board's newest version can't be read" };
  // A tip brings everything before it, so what is missing here is not before it.
  const passes = hasCommit(git, from) ? git.run(["merge-base", "--is-ancestor", from, tip]) : { code: 1, stderr: "" };
  if (passes.code !== 0) return passes.code === 1 ? { ok: true, value: "replaced" } : { ok: false, reason: `the board's history can't be read: ${passes.stderr.trim()}` };
  const log = git.out(["-c", "core.quotePath=false", "log", "--reverse", "--first-parent", "--no-renames", "--raw", "--full-diff", "--no-abbrev", `--format=%x1e%H%x1f${MARKER}%x1f%an`, `${from}..${tip}`, "--", path]), first = blobs.blobIdsByPath(from);
  if (!log.ok) return log;
  if (!first.ok) return first;
  const after = log.value.split("\x1e").slice(1).map((entry) => {
    const [head = "", ...rest] = entry.split("\n");
    const [commit, marker, person] = head.split("\x1f"), rows = rest.filter((line) => line.startsWith(":")).map((line) => line.split("\t"));
    const [, , , blob = "", kind] = rows.find(([, name]) => name === path)?.[0]?.split(" ") ?? [];
    // Its author's session is in the same commit.
    const bySession = rows.flatMap(([, name = ""]) => sessionOfPath(name))[0];
    return { commit, person, ...(marker && { marker }), ...(bySession && { bySession }), blob: kind === "D" ? undefined : blob };
  });
  const all: (Omit<DocumentVersion, "text"> & { blob: string | undefined })[] = [{ commit: from, blob: first.value.get(path) }, ...after];
  const texts = blobs.readBlobs([...new Set(all.flatMap(({ blob }) => blob ?? []))]);
  if (!texts.ok) return texts;
  return { ok: true, value: all.map(({ blob, ...marked }) => blob === undefined ? marked : { ...marked, text: texts.value.get(blob) ?? "" }) };
}

function commitsBetween(git: Git, from: string | undefined, tip: string): Result<RecordCommit[]> {
  const log = git.out(["-c", "core.quotePath=false", "log", "--reverse", "--first-parent", "--no-renames", "--name-only", "-z", "--format=%x1e%an%x1f%s%x1f" + MARKER + "%x1f" + IMPORT_TRAILERS + "%x1f" + TOLD, from === undefined ? tip : `${from}..${tip}`, "--"]);
  if (!log.ok) return log;
  return {
    ok: true,
    value: log.value.split("\x1e").slice(1).map((entry) => {
      const [head = "", ...rows] = entry.split("\0");
      const paths = rows.map(row => row.replace(/^\n/, "")).filter(Boolean);
      const [person = "", subject = "", marker = "", trailers = "", said = ""] = head.split("\x1f");
      const imported = trailers.split(",").flatMap(line => {
        const id = /^(c[1-9]\d*) [a-f0-9]{40}$/.exec(line)?.[1];
        return id && paths.includes(cardDocPath(id)) && paths.includes(sourceDocPath(id, "a")) ? [id] : [];
      });
      const bySession = paths.flatMap(sessionOfPath)[0], told = said.split("\x1d").flatMap((line) => readTold(line) ?? []);
      return { person, subject, paths, ...(told.length && { told }), ...(imported.length && { imported }), ...(bySession && { bySession }), ...(marker && { marker }) };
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
