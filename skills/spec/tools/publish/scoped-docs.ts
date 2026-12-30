import { originTip } from "../core/local-commits";
import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { findable, isSpecDocPath } from "../core/spec-folders";
import { inMainFolder } from "../workspaces/main-folder-turn";
import { entriesAt } from "./commit-onto";
import { documentDelta, receipts, type DocumentDelta } from "./doc-receipts";
import { checkScope, commitAt, publicationScope, requireValue, type SaveScope } from "./save-scope";

export interface CapturedDocs extends DocumentDelta {
  requestId?: string;
  scope: SaveScope;
  folder: string;
  also: string[];
}

function directories(git: Git, ref: string, paths: string[] = []) {
  const listed = git.run(["--literal-pathspecs", "ls-tree", "-d", "-z", "--name-only", ref, "--", ...paths]);
  if (listed.code) throw Error("cannot verify committed spec folders");
  return listed.stdout.split("\0").filter(Boolean);
}

function folderOf(git: Git, branch: string, spec: string, base: string, source: string) {
  const folder = "docs/specs/" + spec;
  if (!spec || findable(folder) !== spec) throw Error("invalid spec name");
  const found = new Set<string>();
  for (const ref of [source, base]) {
    const candidates = [folder, ...directories(git, ref).map(dir => dir + "/" + folder)];
    for (const dir of directories(git, ref, candidates)) if (findable(dir) === spec) found.add(dir);
  }
  if (!found.size) {
    for (const { path } of receipts(git, branch, p => p.includes(folder + "/"))) {
      const dir = path.slice(0, path.indexOf(folder + "/") + folder.length);
      if (findable(dir) === spec) found.add(dir);
    }
  }
  if (found.size !== 1) throw Error(found.size ? "ambiguous spec folder for " + spec : "no committed spec named " + spec);
  return [...found][0]! + "/";
}

export function checkedEntries(git: Git, ref: string, paths: string[]) {
  const raw = requireValue(entriesAt(git, ref, paths));
  const found = new Set<string>();
  for (const line of raw.split("\0").filter(Boolean)) {
    const path = line.slice(line.indexOf("\t") + 1);
    if (!paths.includes(path) || !line.startsWith("100644 blob ")) throw Error("expected an ordinary document: " + path);
    found.add(path);
  }
  return { raw, found };
}

export function verifyCompanions(git: Git, { source, base, bases }: DocumentDelta, also: string[]) {
  if (also.some(path => !isSpecDocPath(path) || path.startsWith("../") || path.endsWith("/")))
    throw Error("--also requires a document inside the repository");
  const old = checkedEntries(git, base, also), current = checkedEntries(git, source, also);
  for (const path of also) {
    if (!old.found.has(path) && !current.found.has(path) && !bases[path]) throw Error("no committed companion " + path);
  }
}

export function captureDocs(projectDir: string, runner: Runner, main: string, spec: string, extra: readonly string[]) {
  const scope = publicationScope(gitAt(projectDir, runner), main, "publish-docs", spec);
  if (scope.branch !== main) return;
  const git = gitAt(scope.top, runner);
  return requireValue(inMainFolder(scope.common, () => {
    checkScope(git, scope);
    const source = commitAt(git), tip = requireValue(originTip(git, main));
    const base = requireValue(git.out(["--no-replace-objects", "merge-base", source, tip]));
    const folder = folderOf(git, main, spec, base, source);
    const also = [...new Set(extra.map(path => relative(scope.top, resolve(realpathSync(projectDir), path))))].sort();
    const delta = documentDelta(git, main, tip, source, base, path => path.startsWith(folder) || also.includes(path));
    verifyCompanions(git, delta, also);
    checkedEntries(git, source, delta.paths);
    return { scope, folder, also, ...delta };
  }));
}
