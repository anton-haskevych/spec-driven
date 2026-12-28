import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { commitOnto, withoutPaths } from "./commit-onto";
import { checkedEntries, type CapturedDocs } from "./scoped-docs";
import { changedPaths, requireValue } from "./save-scope";
import { containsCommit } from "./save-send";

function overlay(git: Git, from: string, paths: string[]) {
  const { raw, found } = checkedEntries(git, from, paths);
  return raw + withoutPaths(paths.filter(path => !found.has(path)));
}

export function sides(git: Git, request: CapturedDocs, tip: string) {
  const { paths, source, base, bases } = request;
  if (!containsCommit(git, tip, base)) throw Error("destination no longer contains the comparison base");
  let comparison = base, remote = tip;
  const overrides = paths.filter(path => bases[path]);
  if (overrides.length) {
    const entries = [...Map.groupBy(overrides, path => bases[path]!)].map(([ref, group]) => overlay(git, ref, group)).join("");
    comparison = requireValue(commitOnto(git, base, entries, "Compare accepted local documents"));
    remote = requireValue(git.out(["commit-tree", tip + "^{tree}", "-p", comparison, "-p", tip, "-m", "Compare destination"]));
  }
  const docs = requireValue(commitOnto(git, comparison, overlay(git, source, paths), "Apply selected documents"));
  return { remote, docs };
}

function direct(git: Git, request: CapturedDocs, tip: string) {
  const { source, base, bases, paths } = request;
  if (base !== tip || Object.keys(bases).length) return false;
  const history = git.run(["--no-replace-objects", "log", "--raw", "--no-renames", "--format=%P%x00", "-z", tip + ".." + source]);
  if (history.code) throw Error("cannot verify outgoing history");
  const fields = history.stdout.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!.trim();
    if (!field) continue;
    if (!field.startsWith(":")) {
      if (field.includes(" ")) return false;
    } else if (!/^:(000000|100644) (000000|100644) /.test(field) || !paths.includes(fields[++i]!)) return false;
  }
  return true;
}

export function proposalFromTree(git: Git, request: CapturedDocs, tip: string, tree: string) {
  const paths = changedPaths(git, tip, tree);
  if (paths.some(path => !request.paths.includes(path))) throw Error("changes outside the captured documents");
  checkedEntries(git, tip, paths);
  checkedEntries(git, tree, paths);
  if (!paths.length) return tip;
  return requireValue(git.out(["commit-tree", tree, "-p", tip, "-m", "docs(spec): publish " + request.scope.spec]));
}

export function propose(git: Git, request: CapturedDocs, tip: string) {
  if (!request.paths.length || containsCommit(git, tip, request.source)) return { commit: tip };
  if (direct(git, request, tip)) return { commit: request.source };
  const { remote, docs } = sides(git, request, tip);
  const merged = mergeTree(git, remote, docs);
  if (merged.kind === "failed") throw Error(merged.reason);
  if (merged.kind === "conflict") return { conflict: merged.paths };
  return { commit: proposalFromTree(git, request, tip, merged.tree) };
}
