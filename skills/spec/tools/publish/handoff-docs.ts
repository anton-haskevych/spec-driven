import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { mergeTreeOutcome } from "../core/merge-tree";
import { isSpecDocPath, locateSpecFile } from "../core/spec-folders";
import { commitOnto } from "./commit-onto";

const diff = ["--no-replace-objects", "--literal-pathspecs", "diff", "--no-ext-diff", "--ignore-submodules=none"];

function scopedDelta(git: Git, spec: string, base: string, head: string) {
  const raw = git.run([...diff, "--raw", "--no-abbrev", "--no-renames", "-z", base, head]);
  if (raw.code || raw.stderr || raw.stdout.includes("\ufffd")) return;
  const fields = raw.stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return;
  const paths: string[] = [];
  let index = "";
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1]!;
    if (!isSpecDocPath(path)) continue;
    const [old, mode, , sha, status] = fields[i]!.split(" ");
    if (locateSpecFile("/" + path)?.spec.name !== spec || !sha || !fullCommit(sha)
      || !/^:(000000|100644|100755)$/.test(old ?? "") || !/^(000000|100644|100755)$/.test(mode ?? "")
      || !/^[AMD]$/.test(status ?? "")) return;
    paths.push(path);
    index += (status === "D" ? "0" : mode) + " " + sha + "\t" + path + "\0";
  }
  return { paths, index };
}

export function handoffDocsProblem(git: Git, spec: string, start: string, head: string, main: string) {
  const base = git.out(["--no-replace-objects", "merge-base", "--all", head, main]);
  if (!base.ok || !fullCommit(base.value)
    || git.run(["--no-replace-objects", "merge-base", "--is-ancestor", start, head]).code !== 0)
    return "cannot establish handoff base";
  const delta = scopedDelta(git, spec, base.value, head);
  if (!delta) return "unsupported or out-of-scope documentation changes";
  if (!delta.paths.length) return;
  const exact = git.run([...diff, "--quiet", main, head, "--", ...delta.paths]);
  if (!exact.code) return;
  if (exact.code !== 1) return "cannot compare published documentation";
  const commit = commitOnto(git, base.value, delta.index, "Check published handoff");
  if (!commit.ok) return commit.reason;
  const replay = mergeTreeOutcome(git.run(["--no-replace-objects", "merge-tree", "--write-tree",
    "--name-only", "--no-messages", "-z", main, commit.value]));
  if (replay.kind === "failed") return replay.reason;
  const dest = git.out(["--no-replace-objects", "rev-parse", "--verify", main + "^{tree}"]);
  if (replay.kind !== "clean" || !dest.ok || !fullCommit(dest.value) || replay.tree !== dest.value)
    return "documentation pending on default branch: " + delta.paths.join(", ");
}
