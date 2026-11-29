import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { commitOnto } from "./commit-onto";
import { mergeSnapshotBack } from "./publish";
import { codeOnDefaultBranch, pushBranch, SAVE } from "./push";
import { remoteLine } from "./render";
import type { DocsSide } from "./resolve-docs";
import { buildSnapshot } from "./snapshot";
import { syncLine, syncMain } from "./sync-main";

// The publish snapshot is the docs side; afterwards the branch merges it back (so the next publish starts from it)
// and takes main's resolved copies, so its own copies stop conflicting on the next publish and at PR merge.
export function branchSide(git: Git, branch: string, defaultBranch: string, spec?: string): DocsSide {
  return {
    pick(tip) {
      const snapshot = buildSnapshot(git, { main: tip, ...(spec ? { spec } : {}) });
      if (!snapshot.ok) return snapshot;
      if (snapshot.value.kind === "nothing") return { ok: false, reason: "this branch has no spec docs main lacks — nothing to resolve" };
      return { ok: true, value: snapshot.value.commit };
    },
    catchUp(main, docs) {
      const merged = mergeSnapshotBack(git, docs);
      if (!merged.ok) return merged;
      const taken = takeResolved(git, main, docs);
      if (!taken.ok) return taken;
      const pushed = pushBranch(git, { defaultBranch }, SAVE);
      const line = pushed.kind === "pushed" ? remoteLine(pushed, defaultBranch, main) : `resolve-docs: ${branch} not pushed (${pushed.reason}); the next push carries it`;
      return { ok: true, value: { checkout: branch, lines: [line] } };
    },
  };
}

// Local main's own spec-doc commits are the docs side; code on main is never sent.
export function mainSide(git: Git, defaultBranch: string): DocsSide {
  return {
    pick(tip) {
      const code = codeOnDefaultBranch(git, defaultBranch, `${tip}..HEAD`);
      if (code) return { ok: false, reason: code };
      const ahead = git.out(["rev-list", "--count", `${tip}..HEAD`]);
      if (ahead.ok && ahead.value === "0") return { ok: false, reason: `${defaultBranch} holds nothing origin lacks — nothing to resolve` };
      return git.out(["rev-parse", "HEAD"]);
    },
    catchUp() {
      const synced = syncMain(git, defaultBranch);
      const line = syncLine(synced) ?? "";
      return synced.kind === "refused" ? { ok: false, reason: line } : { ok: true, value: { checkout: defaultBranch, lines: [line] } };
    },
  };
}

function takeResolved(git: Git, main: string, docs: string): Result<void> {
  const files = names(git, ["diff", "--name-only", "-z", `${docs}^1`, docs]);
  const differing = files.length > 0 ? names(git, ["diff", "--name-only", "-z", "HEAD", main, "--", ...files]) : [];
  if (differing.length === 0) return { ok: true, value: undefined };
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const entries = git.run(["ls-tree", "-z", main, "--", ...differing]);
  const commit = commitOnto(git, head.value, entries.stdout, `docs(spec): take main's resolved ${differing.join(", ")}`);
  if (!commit.ok) return commit;
  const moved = git.run(["merge", "-q", "--ff-only", commit.value]);
  if (moved.code === 0) return { ok: true, value: undefined };
  return { ok: false, reason: `local edits are in the way of ${differing.join(", ")}; commit them, then git merge --ff-only ${commit.value}` };
}

function names(git: Git, args: readonly string[]): string[] {
  const listed = git.out(args);
  return listed.ok ? listed.value.split("\0").filter(Boolean) : [];
}
