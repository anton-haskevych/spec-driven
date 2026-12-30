import type { Git } from "../core/git";
import { commitOnto, entriesAt, withoutPaths } from "./commit-onto";
import { codeOnDefaultBranch, countCommits } from "./push";
import { remoteLine } from "./render";
import type { DocsSide } from "./resolve-docs";
import { mergeIntoCheckout } from "./snapshot-checkout";
import { changedPaths, checkOnlyDocs, requireValue } from "./save-scope";
import { advertised, send, trackBranch } from "./save-send";
import { buildSnapshot } from "./snapshot";

export function branchSide(git: Git, branch: string, defaultBranch: string, spec?: string): DocsSide {
  return {
    pick(tip, source) {
      const snapshot = buildSnapshot(git, { main: tip, spec, source });
      if (!snapshot.ok) return snapshot;
      if (snapshot.value.kind === "nothing") return { ok: false, reason: "this branch has no spec docs main lacks — nothing to resolve" };
      checkOnlyDocs([...snapshot.value.files, ...snapshot.value.deleted]);
      return { ok: true, value: snapshot.value.commit };
    },
    catchUp(save, main, docs) {
      const { state } = save;
      if (state.accepted === "catch-up") return { checkout: branch, lines: [] };
      const paths = changedPaths(git, docs + "^1", docs);
      checkOnlyDocs(paths);
      if (!state.merge) {
        state.merge = resolvedMerge(git, state.source, main, docs, paths);
        save.record();
      }
      mergeIntoCheckout(save, state.merge);
      const expected = advertised(git, branch);
      const commits = requireValue(countCommits(git, ["--first-parent", (expected || state.source) + ".." + state.merge]));
      if (send(save, { step: "catch-up", branch, expected, commit: state.merge, paths }, state.merge) === "race")
        throw Error("branch changed during catch-up");
      trackBranch(git, branch);
      const line = remoteLine({ branch, commits, behind: requireValue(countCommits(git, [state.merge + ".." + main])) }, defaultBranch, main);
      return { checkout: branch, lines: [line] };
    },
  };
}

export function mainSide(git: Git, defaultBranch: string): DocsSide {
  return {
    pick(tip, source) {
      const code = codeOnDefaultBranch(git, defaultBranch, tip + ".." + source);
      if (code) return { ok: false, reason: code };
      const ahead = git.out(["rev-list", "--count", tip + ".." + source]);
      if (!ahead.ok) return ahead;
      if (ahead.value === "0") return { ok: false, reason: defaultBranch + " holds nothing origin lacks — nothing to resolve" };
      return { ok: true, value: source };
    },
    catchUp(save, main) {
      mergeIntoCheckout(save, main);
      return { checkout: defaultBranch, lines: [] };
    },
  };
}

// Prepare the exact local result before touching the checkout. The original
// snapshot remains a parent even when the resolution differs from its files.
function resolvedMerge(git: Git, source: string, main: string, docs: string, paths: string[]) {
  if (!paths.length) throw Error("cannot verify resolution paths");
  const entries = entriesAt(git, main, paths);
  if (!entries.ok) throw Error("cannot verify resolved files on main (" + entries.reason + ")");
  const onMain = new Set(entries.value.split("\0").map((entry) => entry.slice(entry.indexOf("\t") + 1)));
  const gone = paths.filter((path) => !onMain.has(path));
  const resolved = requireValue(commitOnto(git, source, entries.value + withoutPaths(gone), "docs(spec): take resolved files"));
  return requireValue(git.out(["commit-tree", resolved + "^{tree}", "-p", source, "-p", docs,
    "-m", "Merge resolved document snapshot " + docs]));
}
