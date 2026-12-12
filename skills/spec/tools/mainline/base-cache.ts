import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { fullCommit } from "../core/commit";
import { stateDirIn, type Git } from "../core/git";
import type { Result } from "../core/result";
import { extractDocs } from "./exact-docs";
export { PUBLISHED_OBJECTS } from "./exact-docs";

// Bump when the cache's contents change, so a folder made by an older version is never reused.
export const BASE_LAYOUT = 5;
export const BASE_CACHE_KEEP = 2;
const TEMP_PREFIX = ".tmp-";

export async function baseCache(git: Git, sha: string, commonDir: string): Promise<Result<string>> {
  if (!fullCommit(sha)) return { ok: false, reason: "expected a full base commit ID" };
  const root = stateDirIn(commonDir, "base");
  const dir = join(root, `${sha}.${BASE_LAYOUT}`);
  if (isFilled(dir)) {
    markUsed(dir);
    return { ok: true, value: dir };
  }
  mkdirSync(root, { recursive: true });
  const scratch = mkdtempSync(join(root, TEMP_PREFIX));
  try {
    const extracted = extractDocs(git, sha, scratch, "specs");
    if (!extracted.ok) return extracted;
    moveIntoPlace(extracted.value, dir);
    pruneBases(root, BASE_CACHE_KEEP);
    return { ok: true, value: dir };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// An empty folder is a cache that never got its files: extract again rather than show a board with no specs.
function isFilled(dir: string): boolean {
  return existsSync(dir) && readdirSync(dir).length > 0;
}

// Another run may have extracted the same sha first; its rename wins and this copy is dropped.
export function moveIntoPlace(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (cause) {
    if (!existsSync(to)) throw cause;
    rmSync(from, { recursive: true, force: true });
  }
}

export function pruneBases(root: string, keep: number): void {
  const bases = readdirSync(root)
    .filter((name) => !name.startsWith(TEMP_PREFIX))
    .map((name) => ({ path: join(root, name), used: statSync(join(root, name)).mtimeMs }))
    .toSorted((a, b) => b.used - a.used);
  for (const stale of bases.slice(keep)) rmSync(stale.path, { recursive: true, force: true });
}

function markUsed(dir: string): void {
  const now = new Date();
  utimesSync(dir, now, now);
}
