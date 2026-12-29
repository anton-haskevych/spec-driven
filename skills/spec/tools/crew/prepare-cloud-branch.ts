import { fastForward } from "../core/fast-forward";
import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { pinDefault } from "../publish/snapshot";
import type { StartFacts } from "./start-evidence";
import { missingCode } from "./required-code";
import { contains } from "./read-landed-work";

const refuse = (reason: string) => ({ ok: false, reason } as const);

export interface CloudBase {
  branch: string;
  head: string;
  refs: ReadonlyMap<string, string>;
}

export function changedRefs(git: Git, refs: ReadonlyMap<string, string>, absent?: string): string | undefined {
  const listed = git.out(["ls-remote", "--refs", "origin", ...refs.keys(), ...absent ? [absent] : []], NETWORK);
  if (!listed.ok) return listed.reason;
  const lines = new Set(listed.value.split("\n"));
  for (const [ref, sha] of refs) {
    if (!lines.has(sha + "\t" + ref)) return `${ref} changed on origin during cloud launch`;
  }
  return lines.size === refs.size ? undefined : "unexpected refs during cloud launch";
}

export function changedCheckout(git: Git, branch: string, head: string): string | undefined {
  const open = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!open.ok || open.value !== branch) return `expected ${branch} in the cloud worker's folder`;
  const current = git.out(["rev-parse", "HEAD"]);
  if (!current.ok || current.value !== head) return `${branch} moved during cloud launch`;
  if (git.run(["rev-parse", "--verify", "-q", "MERGE_HEAD"]).code !== 1) return "cannot confirm that the previous merge finished";
}

export function prepareCloudBranch(git: Git, branch: string, sources: string[], claim: [string, string], facts?: StartFacts): Result<CloudBase> {
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const refs = new Map([claim]);
  let base = head.value;
  for (const name of sources.length ? [branch, ...sources] : []) {
    const tip = pinDefault(git, name);
    if (!tip.ok && tip.absent && name === branch) continue;
    if (!tip.ok) return tip;
    if (name !== branch) refs.set("refs/heads/" + name, tip.value);
    const next = mergeSource(git, base, name, tip.value);
    if (!next.ok) return next;
    base = next.value;
  }
  const stopped = (facts && missingCode(git, base, facts)) ?? changedRefs(git, refs) ?? changedCheckout(git, branch, head.value);
  if (stopped) return refuse(stopped);
  if (base !== head.value) {
    const moved = fastForward(git, base);
    if (!moved.ok) return moved;
  }
  refs.set("refs/heads/" + branch, base);
  return { ok: true, value: { branch, head: base, refs } };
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
