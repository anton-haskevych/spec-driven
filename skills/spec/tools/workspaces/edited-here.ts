import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { readTextIfExists } from "../core/files";
import type { Git } from "../core/git";
import { findable, SPEC_ROOT_FILE, specRoots } from "../core/spec-folders";

export interface EditedHere {
  // By path from the project's folder. Undefined: this checkout removed it.
  files: ReadonlyMap<string, string | undefined>;
  // A file that main lacks and Git doesn't know yet.
  late(path: string): string | undefined;
}

// What a spec's facts are read from. The rest of its folder can be large.
const SPEC_FILE = /^((?:[^/]+\/)?docs\/specs\/[^/]+)\/(?:[^/]+\.md|revision\.json|(?:phases|in-flight)\/.+\.md)$/;
// The same for Git, which looks at every file that it is asked about.
const READ_FROM_SPEC = ["*.md", "revision.json", "phases/**", "in-flight/**"];
// These change a spec that main already has when somebody adds them.
const ADDED_LATER = ["progress.md", "code-map.md", "revision.json"];
// A commit is read this deep from the root of the repository (committed-files.ts).
const READ_FROM_COMMIT = /^(?:[^/]+\/)?docs\/specs$/;

// How this checkout's spec documents differ from `commit`: its own commits since they parted, and what isn't committed. A
// checkout that is only behind has changed nothing. Undefined: Git can't tell, or the commit's documents can't hold them all.
// `git status` would answer too, but it walks every folder, which costs more than reading all specs.
export function editedHere(git: Git, projectDir: string, { commit, prefix, paths }: { commit: string; prefix: string; paths: readonly string[] }): EditedHere | undefined {
  const onDisk = specRoots(projectDir);
  if (onDisk.some(root => !READ_FROM_COMMIT.test(prefix + root))) return undefined;
  const known = new Set(paths);
  const roots = new Set([...onDisk, ...paths.flatMap(path => /^((?:[^/]+\/)?docs\/specs)\//.exec(path)?.[1] ?? [])]);
  if (!roots.size) return { files: new Map(), late: () => undefined };
  // Both names of a moved file count, or the old one would come back from main.
  const diff = git.run(["--no-optional-locks", "diff", "--name-only", "--no-renames", "--no-relative", "-z", "--merge-base", commit, "--", ...[...roots].flatMap(root => READ_FROM_SPEC.map(files => `:(glob)${root}/*/${files}`))]);
  if (diff.code !== 0) return undefined;
  const changed = new Set(diff.stdout.split("\0").filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)).filter(path => SPEC_FILE.test(path)));
  const isNew = (path: string) => !known.has(path) && !changed.has(path);
  const unlisted = unknownToGit(git, addedFiles(projectDir, onDisk, known).filter(isNew));
  if (!unlisted) return undefined;
  const read = (path: string) => readTextIfExists(join(projectDir, path));
  return {
    files: new Map([...changed, ...unlisted.flatMap(path => path.endsWith("/" + SPEC_ROOT_FILE) ? specFilesIn(projectDir, dirname(path)) : [path])].map(path => [path, read(path)])),
    late: path => isNew(path) && existsSync(join(projectDir, path)) && unknownToGit(git, [path])?.length ? read(path) : undefined,
  };
}

function addedFiles(projectDir: string, roots: readonly string[], known: ReadonlySet<string>): string[] {
  return roots.flatMap(root => readdirSync(join(projectDir, root)).map(name => root + "/" + name)).filter(folder => findable(folder) !== undefined)
    .flatMap(folder => [SPEC_ROOT_FILE, ...ADDED_LATER].map(file => folder + "/" + file))
    .filter(path => !known.has(path) && existsSync(join(projectDir, path)));
}

// One that Git tracks and nobody changed here was removed on main while this checkout is behind.
function unknownToGit(git: Git, paths: readonly string[]): string[] | undefined {
  if (!paths.length) return [];
  const listed = git.run(["ls-files", "-z", "--", ...paths.map(path => ":(literal)" + path)]);
  if (listed.code !== 0) return undefined;
  const tracked = new Set(listed.stdout.split("\0"));
  return paths.filter(path => !tracked.has(path));
}

function specFilesIn(projectDir: string, folder: string): string[] {
  return [...new Bun.Glob("**/*.{md,json}").scanSync({ cwd: join(projectDir, folder) })].map(file => folder + "/" + file).filter(path => SPEC_FILE.test(path));
}
