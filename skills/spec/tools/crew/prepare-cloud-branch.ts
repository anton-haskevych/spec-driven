import { fastForward } from "../core/fast-forward";
import { activeBranch, headCommit, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { mergeTree } from "../core/merge-tree";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { pinDefault } from "../publish/snapshot";
import type { StartFacts } from "./start-evidence";
import { missingCode } from "./required-code";
import { contains } from "../core/contains-commit";

const refuse = (reason: string) => ({ ok: false, reason } as const);

export interface CloudBase {
  branch: string;
  head: string;
  refs: ReadonlyMap<string, string>;
  // Main is not in there because of these files, and the worker merges it.
  conflicts?: readonly string[];
}

// `main` moves all the time, so it is merged and not pinned.
// Origin deletes a shared branch once its PR is merged. What it had is on main then, which is enough for setup and checks.
interface Sources { shared?: string; sharedMayBeGone?: boolean; main: string }

export function changedRefs(git: Git, refs: ReadonlyMap<string, string>, absent?: string): string | undefined {
  const listed = networkGit(git).out(["ls-remote", "--refs", "origin", ...refs.keys(), ...absent ? [absent] : []], NETWORK);
  if (!listed.ok) return listed.reason;
  const lines = new Set(listed.value.split("\n"));
  for (const [ref, sha] of refs) {
    if (!lines.has(sha + "\t" + ref)) return `${ref} changed on origin during cloud launch`;
  }
  return lines.size === refs.size ? undefined : "unexpected refs during cloud launch";
}

export function changedCheckout(git: Git, branch: string, head: string): string | undefined {
  const open = activeBranch(git);
  if (!open.ok || open.value !== branch) return `expected ${branch} in the cloud worker's folder`;
  const current = headCommit(git);
  if (!current.ok || current.value !== head) return `${branch} moved during cloud launch`;
  if (git.run(["rev-parse", "--verify", "-q", "MERGE_HEAD"]).code !== 1) return "cannot confirm that the previous merge finished";
}

export function prepareCloudBranch(git: Git, branch: string, { shared, sharedMayBeGone, main }: Sources, claim: [string, string], facts?: StartFacts): Result<CloudBase> {
  const head = headCommit(git);
  if (!head.ok) return head;
  const refs = new Map([claim]);
  let base = head.value;
  for (const name of shared ? [branch, shared] : [branch]) {
    const tip = pinDefault(git, name);
    if (!tip.ok && tip.absent && (name === branch || sharedMayBeGone)) continue;
    if (!tip.ok) return tip;
    if (name !== branch) refs.set("refs/heads/" + name, tip.value);
    const next = mergeSource(git, base, name, tip.value);
    if (!next.ok) return next;
    base = next.value;
  }
  // Somebody else can move origin/main while it is read. Then the second time finds what they brought.
  const first = pinDefault(git, main), tip = first.ok ? first : pinDefault(git, main);
  if (!tip.ok) return tip;
  const latest = mergeSource(git, base, main, tip.value);
  if (latest.ok) base = latest.value;
  else if (!latest.conflicts || needsMain(git, base, facts)) return refuse(latest.reason);
  const conflicts = latest.ok ? undefined : latest.conflicts;
  const stopped = (facts && missingCode(git, base, facts)) ?? changedRefs(git, refs) ?? changedCheckout(git, branch, head.value);
  if (stopped) return refuse(stopped);
  if (base !== head.value) {
    const moved = fastForward(git, base);
    if (!moved.ok) return moved;
  }
  refs.set("refs/heads/" + branch, base);
  return { ok: true, value: { branch, head: base, refs, ...(conflicts && { conflicts }) } };
}

// What is deployed is on main, and no merge commit is noted for it.
const needsMain = (git: Git, base: string, facts?: StartFacts) => facts !== undefined
  && (missingCode(git, base, facts) !== undefined || facts.producers.some(({ until }) => until === "deployed"));

type Merged = { ok: true; value: string } | { ok: false; reason: string; conflicts?: readonly string[] };

// Keep the lane as first parent for worker attribution.
function mergeSource(git: Git, base: string, name: string, tip: string): Merged {
  const held = contains(git, base, tip);
  if (held === "unknown") return refuse(`cannot check whether the lane contains origin/${name}`);
  if (held) return { ok: true, value: base };
  const merged = mergeTree(git, base, tip);
  if (merged.kind === "failed") return refuse(merged.reason);
  if (merged.kind === "conflict") return { ...refuse(`merge origin/${name} in the lane first. Conflicts in ${merged.paths.join(", ")}`), conflicts: merged.paths };
  return git.out(["commit-tree", merged.tree, "-p", base, "-p", tip, "-m", `Merge origin/${name} into the cloud worker's lane`]);
}
