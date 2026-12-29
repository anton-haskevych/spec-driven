import { createHash } from "node:crypto";
import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import type { Result } from "../core/result";

// By path from the root of the repository. A review is only known to be there, nobody reads it from a commit.
export type CommittedFiles = Map<string, string | null>;

export interface FileChanges {
  files: CommittedFiles;
  gone: string[];
}

export const PUBLISHED_OBJECTS = { env: { GIT_NO_REPLACE_OBJECTS: "1" } } as const;
// Raise this when another set of files is read, so what was kept before isn't used.
export const FILES_LAYOUT = 2;
const READ_SET = ["docs/specs/*/revision.json", "docs/specs/*/*.md", "docs/specs/*/phases/**/*.md", "docs/specs/*/in-flight/*.md"]
  .flatMap((pattern) => [new Bun.Glob(pattern), new Bun.Glob("*/" + pattern)]);
const REVIEW = /^(?:[^/]+\/)?docs\/specs\/[^/]+\/reviews\/./;
const SPEC_ROOTS = [":(top)docs/specs", ":(top,glob)*/docs/specs/**"];
const ABSENT = "000000";
const unsafe = { ok: false, reason: "cannot verify published document paths and blobs" } as const;

interface Entry {
  path: string;
  mode: string;
  id: string;
}

export interface Selection {
  first: string;
  include(first: string | undefined): (path: string) => boolean;
}

// One tree listing. A named view can use the published settings to decide which phase files still carry plan edges.
export function filesAt(git: Git, sha: string, folder?: string, selection?: Selection): Result<CommittedFiles> {
  if (!fullCommit(sha)) return unsafe;
  const scope = folder ? ["--", ":(literal)" + folder] : [];
  const listing = git.run(["ls-tree", "-r", "--full-tree", "-z", sha, ...scope], PUBLISHED_OBJECTS);
  const rows = listing.stdout.split("\0");
  if (listing.code || listing.stderr || rows.pop() !== "") return unsafe;
  const entries: Entry[] = [];
  for (const row of rows) {
    const [, mode, id, path] = /^(\d{6}) (?:blob|commit) ([a-f0-9]+)\t(.+)$/s.exec(row) ?? [];
    if (!path || !mode || !id) return unsafe;
    if (path.includes("docs/specs/")) entries.push({ path, mode, id });
  }
  if (!selection) return textsOf(git, sha, entries);
  const header = textsOf(git, sha, entries.filter(row => row.path === selection.first));
  if (!header.ok) return header;
  const include = selection.include(header.value.get(selection.first) ?? undefined);
  const rest = textsOf(git, sha, entries.filter(row => row.path !== selection.first && include(row.path)));
  if (!rest.ok) return rest;
  return { ok: true, value: new Map([...header.value, ...rest.value]) };
}

// What another commit has differently. A moved file is one that is gone and one that is new.
export function changesBetween(git: Git, from: string, to: string): Result<FileChanges> {
  const diff = git.run(["diff-tree", "-r", "-z", "--no-renames", from, to, "--", ...SPEC_ROOTS], PUBLISHED_OBJECTS);
  const parts = diff.stdout.split("\0");
  if (diff.code || diff.stderr || parts.pop() !== "" || parts.length % 2) return unsafe;
  const entries: Entry[] = [], gone: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const [, mode, id] = /^:\d{6} (\d{6}) [a-f0-9]+ ([a-f0-9]+) [A-Z]$/.exec(parts[index]!) ?? [];
    const path = parts[index + 1];
    if (!path || !mode || !id) return unsafe;
    if (mode === ABSENT) gone.push(path);
    else entries.push({ path, mode, id });
  }
  const files = textsOf(git, to, entries);
  return files.ok ? { ok: true, value: { files: files.value, gone } } : files;
}

function textsOf(git: Git, commit: string, entries: readonly Entry[]): Result<CommittedFiles> {
  const files: CommittedFiles = new Map();
  const ids = new Map<string, string>();
  for (const { path, mode, id } of entries) {
    if (id.length !== commit.length || path.includes("\uFFFD") || path.includes("\\")
      || path.split("/").some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) return unsafe;
    if (REVIEW.test(path)) files.set(path, null);
    if (!READ_SET.some((pattern) => pattern.match(path))) continue;
    if ((mode !== "100644" && mode !== "100755") || ids.has(path)) return unsafe;
    ids.set(path, id);
  }
  const texts = blobs(git, new Set(ids.values()));
  if (!texts.ok) return texts;
  for (const [path, id] of ids) files.set(path, texts.value.get(id)!);
  return { ok: true, value: files };
}

// Check each raw blob's identity, since the runner transports stdout as UTF-8 and cannot represent arbitrary bytes.
function blobs(git: Git, ids: Set<string>): Result<Map<string, string>> {
  const contents = new Map<string, string>();
  if (!ids.size) return { ok: true, value: contents };
  const read = git.run(["cat-file", "--batch"], { ...PUBLISHED_OBJECTS, stdin: [...ids].join("\n") + "\n" });
  if (read.code || read.stderr) return unsafe;
  const bytes = Buffer.from(read.stdout);
  let cursor = 0;
  for (const id of ids) {
    const line = bytes.indexOf(10, cursor);
    if (line < 0) return unsafe;
    const header = bytes.toString("utf8", cursor, line);
    const length = Number(header.split(" ")[2]);
    const end = line + 1 + length;
    if (!Number.isSafeInteger(length) || length < 0 || header !== id + " blob " + length || bytes[end] !== 10) return unsafe;
    const data = bytes.subarray(line + 1, end);
    const hash = createHash(id.length === 40 ? "sha1" : "sha256").update("blob " + length + "\0").update(data);
    if (hash.digest("hex") !== id) return unsafe;
    contents.set(id, data.toString("utf8"));
    cursor = end + 1;
  }
  return cursor === bytes.length ? { ok: true, value: contents } : unsafe;
}
