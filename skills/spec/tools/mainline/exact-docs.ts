import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import type { Result } from "../core/result";

export const PUBLISHED_OBJECTS = { env: { GIT_NO_REPLACE_OBJECTS: "1" } } as const;
const READ_SET = ["docs/specs/*/*.md", "docs/specs/*/phases/**/*.md", "docs/specs/*/in-flight/*.md"]
  .flatMap((pattern) => [new Bun.Glob(pattern), new Bun.Glob("*/" + pattern)]);
const REVIEWS = /^((?:[^/]+\/)?docs\/specs\/[^/]+\/reviews)\//;
const unsafe = { ok: false, reason: "cannot verify published document paths and blobs" } as const;

interface Documents {
  files: Map<string, string>;
  reviews: Set<string>;
}

function documents(git: Git, sha: string, scope: "specs" | "record"): Result<Documents> {
  const listing = git.run(["ls-tree", "-r", "--full-tree", "-z", sha], PUBLISHED_OBJECTS);
  const rows = listing.stdout.split("\0");
  if (listing.code || listing.stderr || rows.pop() !== "") return unsafe;
  const files = new Map<string, string>();
  const reviews = new Set<string>();
  for (const row of rows) {
    const [, mode, kind, id, path] = /^(\d{6}) (blob|commit) ([a-f0-9]+)\t(.+)$/s.exec(row) ?? [];
    if (!path || !id || id.length !== sha.length) return unsafe;
    if (scope === "specs" && !path.includes("docs/specs/")) continue;
    if (path.includes("\uFFFD") || path.includes("\\")
      || path.split("/").some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) return unsafe;
    if (scope === "specs") {
      const review = REVIEWS.exec(path)?.[1];
      if (review) reviews.add(review);
      if (!READ_SET.some((pattern) => pattern.match(path))) continue;
    }
    if (kind !== "blob" || (mode !== "100644" && mode !== "100755") || files.has(path)) return unsafe;
    files.set(path, id);
  }
  return { ok: true, value: { files, reviews } };
}

// Git archive honors local export attributes. Check each raw blob's identity too,
// since the runner transports stdout as UTF-8 and cannot represent arbitrary bytes.
function blobs(git: Git, ids: Set<string>): Result<Map<string, Buffer>> {
  const contents = new Map<string, Buffer>();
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
    contents.set(id, data);
    cursor = end + 1;
  }
  return cursor === bytes.length ? { ok: true, value: contents } : unsafe;
}

export function extractDocs(git: Git, sha: string, scratch: string, scope: "specs" | "record"): Result<string> {
  if (!fullCommit(sha)) return unsafe;
  const docs = documents(git, sha, scope);
  if (!docs.ok) return docs;
  const { files, reviews } = docs.value;
  const batch = blobs(git, new Set(files.values()));
  if (!batch.ok) return batch;
  const tree = join(scratch, "tree");
  try {
    mkdirSync(tree);
    const directories = new Set([tree]);
    function createDirectory(dir: string) {
      if (directories.has(dir)) return;
      createDirectory(dirname(dir));
      mkdirSync(dir);
      directories.add(dir);
    }
    for (const review of reviews) createDirectory(join(tree, review));
    for (const [path, id] of files) {
      const target = join(tree, path);
      createDirectory(dirname(target));
      const data = batch.value.get(id);
      if (!data) return unsafe;
      writeFileSync(target, data, { flag: "wx" });
    }
    return { ok: true, value: tree };
  } catch { return unsafe; }
}
