import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { parseFrontmatter } from "../core/frontmatter";
import { isSpecDocPath, locateSpecFile } from "../core/spec-folders";

export interface SplitPaths {
  mine: string[];
  otherDocs: string[];
  code: string[];
}

// Porcelain prints a wholly new folder as one `dir/` entry, which may hold this spec's folder.
export function splitUncommitted(paths: readonly string[], specDir: string, also: readonly string[]): SplitPaths {
  const split: SplitPaths = { mine: [], otherDocs: [], code: [] };
  for (const path of paths) {
    if (isMine(path, specDir, also)) split.mine.push(path);
    else if (isSpecDocPath(path)) split.otherDocs.push(path);
    else split.code.push(path);
  }
  return split;
}

const JOURNALS = "{,*/}docs/journals/*.md";

// Repo-relative. A journal says in its frontmatter which specs it is about.
export function journalsAbout(root: string, spec: string): string[] {
  return [...new Bun.Glob(JOURNALS).scanSync({ cwd: root })].filter((path) => {
    const journal = parseFrontmatter(readTextIfExists(join(root, path)) ?? "");
    return journal.kind === "ok" && Array.isArray(journal.data.specs) && journal.data.specs.includes(spec);
  }).sort();
}

function isMine(path: string, specDir: string, also: readonly string[]): boolean {
  if (path.startsWith(specDir) || also.includes(path)) return true;
  return path.endsWith("/") && [specDir, ...also].some((owned) => owned.startsWith(path));
}

export function docOwner(path: string): string {
  return locateSpecFile(`/${path}`)?.spec.name ?? path;
}
