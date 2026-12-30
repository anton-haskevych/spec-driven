import type { AsyncRunner } from "../core/run";
import { ON_A_REMOTE } from "./changes";

// Questions about the history of many folders that Git answers at once. One by one they take up to a third of a second each.

// Which of these heads can have another merge base with main now than when main was at `was`: those that hold a commit that
// only one of both has. It doesn't matter which of them is newer. Undefined: Git couldn't say.
export async function headsThatMoved(runner: AsyncRunner, cwd: string, heads: readonly string[], { was, now }: { was: string; now: string }): Promise<ReadonlySet<string> | undefined> {
  const listed = await runner.run(["git", "rev-list", "--topo-order", "--parents", ...heads, `${was}...${now}`], { cwd });
  if (listed.code !== 0) return undefined;
  const parents = parentsIn(listed.stdout);
  const [before, after] = [reachable(parents, was), reachable(parents, now)];
  const touched = new Set<string>();
  // Parents come first here.
  for (const [commit, from] of parents) if (before.has(commit) !== after.has(commit) || from.some((parent) => touched.has(parent))) touched.add(commit);
  return new Set(heads.filter((head) => touched.has(head)));
}

// What `rev-list --parents` printed, oldest first.
function parentsIn(listed: string): ReadonlyMap<string, readonly string[]> {
  return new Map(listed.split("\n").filter(Boolean).reverse().map((line) => { const [commit = "", ...parents] = line.split(" "); return [commit, parents]; }));
}

// How many commits each of these heads has that no remote is known to have. `known`: commits seen on the remote that no ref
// here says so of. One that is missing here doesn't matter, a head that is does. Undefined: they couldn't be counted.
export async function commitsNowhereElse(runner: AsyncRunner, cwd: string, heads: readonly string[], known: readonly string[]): Promise<ReadonlyMap<string, number> | undefined> {
  const listed = await runner.run(["git", "rev-list", "--topo-order", "--parents", ...new Set(heads), "--ignore-missing", "--not", ...ON_A_REMOTE, ...known], { cwd });
  if (listed.code !== 0) return undefined;
  const parents = parentsIn(listed.stdout);
  return new Map(heads.map((head) => [head, reachable(parents, head).size]));
}

function reachable(parents: ReadonlyMap<string, readonly string[]>, from: string): Set<string> {
  const seen = new Set<string>(), left = [from];
  for (let commit = left.pop(); commit !== undefined; commit = left.pop()) {
    const next = parents.get(commit);
    if (!next || seen.has(commit)) continue;
    seen.add(commit);
    left.push(...next);
  }
  return seen;
}

// A folder can be removed on this answer. A commit that is missing here, or a question that fails, never counts as on main.
export async function headsOnMain(runner: AsyncRunner, cwd: string, heads: readonly string[], main: string): Promise<ReadonlySet<string>> {
  const git = ["git", "--no-replace-objects"], wanted = [...new Set(heads)].filter(Boolean);
  if (!wanted.length) return new Set();
  const found = await runner.run([...git, "cat-file", "--batch-check"], { cwd, stdin: `${wanted.join("\n")}\n` });
  const present = wanted.filter((head) => found.stdout.split("\n").some((line) => line.startsWith(`${head} commit `)));
  if (found.code !== 0 || !present.length) return new Set();
  const beside = await runner.run([...git, "rev-list", ...present, "--not", main], { cwd });
  if (beside.code !== 0) return new Set();
  const elsewhere = new Set(beside.stdout.split("\n"));
  return new Set(present.filter((head) => !elsewhere.has(head)));
}
