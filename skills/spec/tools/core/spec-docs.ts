import { existsSync } from "node:fs";
import { join } from "node:path";
import { readTextIfExists } from "./files";
import { findable, SPEC_ROOT_FILE, type Spec, type SpecFolder } from "./spec-folders";

export type ReadSpecFile = (pathInSpec: string) => string | undefined;

// A spec's documents, wherever they are kept. Those of a commit have no folder, so nothing can join a path to one.
export interface SpecDocs extends Spec {
  dir?: undefined;
  // Where edits to it go: an absolute folder on disk, or one relative to the project in a commit.
  path: string;
  read: ReadSpecFile;
  // A file or a folder of it.
  has(pathInSpec: string): boolean;
}

export type AnySpec = SpecFolder | SpecDocs;

export function docsOf(spec: AnySpec): SpecDocs {
  if (spec.dir === undefined) return spec;
  const { name, dir } = spec;
  return { name, path: dir, read: diskReader(dir), has: (path) => existsSync(join(dir, path)) };
}

export function diskReader(specDir: string): ReadSpecFile {
  return (pathInSpec) => readTextIfExists(join(specDir, pathInSpec));
}

// The spec documents of one commit. Paths are relative to the project's folder.
export interface CommittedDocs {
  commit: string;
  // The project's folder from the root of the repository: empty, or with a slash at its end.
  prefix: string;
  read(path: string): string | undefined;
  // Every document with its path.
  texts(): [path: string, text: string][];
  // The same with the documents that are only known to be there.
  files(): Map<string, string | null>;
  // The Markdown files directly in a folder, by name.
  filesIn(folder: string): string[];
  specs(): SpecDocs[];
  named(spec: string): SpecDocs[];
}

// `files`: by path from the root of the repository. One without a text is only known to be there.
export function committedDocs(commit: string, files: ReadonlyMap<string, string | null>, prefix = ""): CommittedDocs {
  const read = (path: string) => files.get(prefix + path) ?? undefined;
  let folders: Map<string, string[]> | undefined;
  // Every folder with what is directly in it.
  const contents = () => {
    if (folders) return folders;
    folders = new Map();
    for (const path of files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const parts = path.slice(prefix.length).split("/");
      for (let depth = parts.length - 1; depth > 0; depth--) {
        const folder = parts.slice(0, depth).join("/");
        const inside = folders.get(folder);
        if (inside) inside.push(parts[depth]!);
        else folders.set(folder, [parts[depth]!]);
        if (inside) break;
      }
    }
    return folders;
  };
  const has = (path: string) => files.has(prefix + path) || contents().has(path);
  let specs: SpecDocs[] | undefined;
  const all = () => specs ??= [...contents().keys()].flatMap((folder) => {
    const name = findable(folder);
    return name !== undefined && files.has(`${prefix}${folder}/${SPEC_ROOT_FILE}`)
      ? [{ name, path: folder, read: (path: string) => read(`${folder}/${path}`), has: (path: string) => has(`${folder}/${path}`) }] : [];
  }).toSorted((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  return {
    commit, prefix, read, specs: all,
    texts: () => [...files].flatMap(([path, text]): [string, string][] => (text !== null && path.startsWith(prefix) ? [[path.slice(prefix.length), text]] : [])),
    files: () => new Map([...files].flatMap(([path, text]): [string, string | null][] => path.startsWith(prefix) ? [[path.slice(prefix.length), text]] : [])),
    filesIn: (folder) => (contents().get(folder) ?? []).filter((name) => name.endsWith(".md") && files.has(`${prefix}${folder}/${name}`)).sort(),
    named: (name) => all().filter((spec) => spec.name === name),
  };
}
