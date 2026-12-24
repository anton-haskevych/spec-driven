import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// A spec by name. Only one in a checkout has a folder.
export interface Spec {
  name: string;
  dir?: string | undefined;
}

export interface SpecFolder extends Spec {
  dir: string;
}

export interface SpecFileLocation {
  spec: SpecFolder;
  pathInSpec: string;
}

const TOP_SPEC_ROOT = "docs/specs";
const NESTED_SPEC_ROOT = "*/docs/specs";
export const SPEC_NAME = /^[a-z0-9][a-z0-9-]*$/;
const SPEC_FILE_PATTERN = /^(.*\/docs\/specs\/)([^/]+)\/(.+)$/;
// Same two roots as scanSpecs, for repo-relative paths as git prints them.
const SPEC_DOC_PATH = /^(?:[^/]+\/)?docs\/specs\/./;
// Git prints a folder that is new as a whole without what is in it.
const JOURNAL_PATH = /^(?:[^/]+\/)?docs\/journals\//;
const RESERVED_PREFIX = "_";
// A folder without it is no spec.
export const SPEC_ROOT_FILE = "CLAUDE.md";
const SPEC_FOLDER = /^(?:[^/.][^/]*\/)?docs\/specs\/([^/._][^/]*)$/;

// The name of the spec whose folder this would be, relative to the project. The same two roots as scanSpecs.
export function findable(folder: string): string | undefined {
  return SPEC_FOLDER.exec(folder)?.[1];
}

function scanSpecs(projectDir: string, folder: string): SpecFolder[] {
  const found: SpecFolder[] = [];
  for (const root of [TOP_SPEC_ROOT, NESTED_SPEC_ROOT]) {
    const pattern = `${root}/${folder}/${SPEC_ROOT_FILE}`;
    for (const match of new Bun.Glob(pattern).scanSync({ cwd: projectDir })) {
      const dir = join(projectDir, dirname(match));
      const name = basename(dir);
      if (!name.startsWith(RESERVED_PREFIX)) found.push({ name, dir });
    }
  }
  return found;
}

export function listSpecs(projectDir: string): SpecFolder[] {
  return scanSpecs(projectDir, "*").sort((a, b) => a.name.localeCompare(b.name));
}

// The spec roots present on disk, repo-relative. Literal pathspecs keep `git status` from walking every
// untracked directory the way a `*/docs/specs/**` glob does (0.36 s vs 0.03 s per CRM worktree).
export function specRoots(projectDir: string): string[] {
  if (!existsSync(projectDir)) return [];
  const nested = [...new Bun.Glob(NESTED_SPEC_ROOT).scanSync({ cwd: projectDir, onlyFiles: false })].sort();
  return existsSync(join(projectDir, TOP_SPEC_ROOT)) ? [TOP_SPEC_ROOT, ...nested] : nested;
}

// The outermost folder holding docs/specs, from `start` up to the git root (a `.git` directory, or a
// worktree's `.git` file). Outermost, not nearest: a subproject's own docs/specs must not hide the root's
// _playbook settings and _ledger lessons.
export function findProjectDir(start: string, exists: (path: string) => boolean = existsSync): string {
  let outermost: string | undefined;
  for (let dir = start; ; dir = dirname(dir)) {
    if (exists(join(dir, TOP_SPEC_ROOT))) outermost = dir;
    if (exists(join(dir, ".git")) || dirname(dir) === dir) break;
  }
  return outermost ?? start;
}

// Git's own root for paths under `start`: porcelain paths are relative to it, which findProjectDir's answer
// (the outermost docs/specs holder) need not be. Undefined outside a repository, never a guess.
export function gitRoot(start: string, exists: (path: string) => boolean = existsSync): string | undefined {
  for (let dir = start; ; dir = dirname(dir)) {
    if (exists(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

export function findSpecs(projectDir: string, name: string): SpecFolder[] {
  if (!SPEC_NAME.test(name)) return listSpecs(projectDir).filter(spec => spec.name === name);
  // Match a directory entry. A fully literal path would also follow symlinked spec folders.
  return scanSpecs(projectDir, `[${name[0]}]${name.slice(1)}`);
}

export function resolveSpec(projectDir: string, name: string): SpecFolder | string {
  return optionalSpec(projectDir, name) ?? `no spec named ${name}`;
}

// Only absence permits checking another source. Duplicate names remain an error.
export function optionalSpec(projectDir: string, name: string): SpecFolder | string | undefined {
  const specs = findSpecs(projectDir, name);
  if (specs.length > 1) return `${specs.length} specs are named ${name}; run from the project that holds the one you mean`;
  return specs[0];
}

export function locateSpecFile(filePath: string): SpecFileLocation | undefined {
  const match = SPEC_FILE_PATTERN.exec(filePath);
  if (!match) return undefined;
  const [, rootWithSlash, name, pathInSpec] = match;
  if (!rootWithSlash || !name || !pathInSpec || name.startsWith(RESERVED_PREFIX)) return undefined;
  return { spec: { name, dir: rootWithSlash + name }, pathInSpec };
}

export function isSpecDocPath(repoRelative: string): boolean {
  return SPEC_DOC_PATH.test(repoRelative);
}

// What somebody noted while working. It can be about anybody and the repository can be public, so nothing sends one or asks
// for its commit. A person who wants it published has it committed on a branch, and it goes the way of that branch.
export function isJournalPath(repoRelative: string): boolean {
  return JOURNAL_PATH.test(repoRelative);
}
