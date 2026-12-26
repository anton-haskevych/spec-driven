import { fastForward } from "../core/fast-forward";
import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import type { Result } from "../core/result";
import { pinDefault } from "../publish/snapshot";
import { contains } from "./read-landed-work";

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function prepareCloudBranch(git: Git, branch: string, sources: string[]): Result<string> {
  const open = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!open.ok || open.value !== branch) return refuse(`expected ${branch} in the cloud worker's folder`);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  let base = head.value;
  for (const name of sources.length ? [branch, ...sources] : []) {
    const tip = pinDefault(git, name);
    if (!tip.ok && tip.absent && name === branch) continue;
    if (!tip.ok) return tip;
    const next = mergeSource(git, base, name, tip.value);
    if (!next.ok) return next;
    base = next.value;
  }
  if (base !== head.value) {
    const moved = fastForward(git, base);
    if (!moved.ok) return moved;
  }
  return { ok: true, value: base };
}

// Keep the lane as first parent for worker attribution.
function mergeSource(git: Git, base: string, name: string, tip: string): Result<string> {
  const held = contains(git, base, tip);
  if (held === "unknown") return refuse(`cannot check whether the lane contains origin/${name}`);
  if (held) return { ok: true, value: base };
  const merged = mergeTree(git, base, tip);
  if (merged.kind === "failed") return refuse(merged.reason);
  if (merged.kind === "conflict") return refuse(`merge origin/${name} in the lane first. Conflicts in ${merged.paths.join(", ")}`);
  return git.out(["commit-tree", merged.tree, "-p", base, "-p", tip, "-m", `Merge origin/${name} into the cloud worker's lane`]);
}
