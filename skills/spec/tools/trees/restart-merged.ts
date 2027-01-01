import { contains } from "../core/contains-commit";
import { counted } from "../core/counted";
import { gitAt } from "../core/git";
import { joinHistories, mergeInto } from "../core/merge-commits";
import { previewPaths } from "../core/preview-paths";
import type { Runner } from "../core/run";
import type { Pin } from "../publish/snapshot";
import { advance, type Freshness, type OpenFolder, type Stay } from "./freshness";

// A branch whose PR is merged keeps its name and starts again from main, with the commits that came later. Both histories stay
// its parents, so origin takes it without force.

// The merged PR whose merge the branch in a folder lacks. Without the two commits GitHub hasn't told them to this computer.
export interface MissingMerge { number: number; merge?: string; head?: string }

interface Known { number: number; merge: string; head: string }

// What was fetched for it, or why it can't start again now.
export type Restart = { number: number; main: string } & ({ pull: Known; tip: string } | { problem: string });

export interface RestartPorts {
  missingMerge(folder: OpenFolder, main: string): MissingMerge | undefined;
  fetchPublished(branch: string): Promise<Pin>;
  // Brings what the PR shipped here. Origin keeps it after the branch is deleted.
  fetchShipped(pull: Known, main: string): boolean;
  contains(tip: string, commit: string): boolean;
  // Builds the restart and moves the folder there.
  moveToRestart(folder: OpenFolder, restart: { pull: Known; main: string; tip: string }, stay: () => Stay | undefined): Freshness;
}

// Goes to origin only when a merge is missing. Nothing in the folder changes.
export async function prepareRestart(folder: OpenFolder, main: string, ports: RestartPorts): Promise<Restart | undefined> {
  const missing = ports.missingMerge(folder, main);
  if (!missing) return undefined;
  const { number, merge, head } = missing, cannot = (problem: string): Restart => ({ number, main, problem });
  if (!merge || !head) return cannot("this computer hasn't heard yet which commits it has");
  const tip = await ports.fetchPublished(main);
  if (!tip.ok) return cannot(`origin/${main} could not be read (${tip.reason})`);
  // Otherwise every placement would add a commit and the merge would still be missing.
  if (!ports.contains(tip.value, merge)) return cannot(`origin/${main} doesn't have that merge`);
  const pull = { number, merge, head };
  return ports.fetchShipped(pull, main) ? { number, main, pull, tip: tip.value } : cannot("what it shipped could not be read from origin");
}

// Once the folder has what its own branch has on origin. That can be the restart already.
export function startAgain(folder: OpenFolder, restart: Restart, stay: () => Stay | undefined, ports: RestartPorts): Freshness {
  if (!ports.missingMerge(folder, restart.main)) return { kind: "current" };
  if ("problem" in restart) return leftAlone(restart.number, restart.problem, "Commit nothing here yet and place the phase again in a few minutes.");
  const keep = stay();
  return keep ? staysFor(restart.number, keep) : ports.moveToRestart(folder, restart, stay);
}

const leftAlone = (pull: number, why: string, next: string): Freshness => ({ kind: "merge-missing", pull, why, next });

function staysFor(pull: number, { kind, why }: Stay): Freshness {
  switch (kind) {
    case "edits": return leftAlone(pull, "this folder has unsaved edits", "Claim the phase, look at them, commit what belongs to this work and place the phase again. They come along.");
    case "own work": return leftAlone(pull, why, "Claim the phase and place it again. Your commits come along.");
    case "others": return leftAlone(pull, why, "The folder was left alone.");
  }
}

export function moveToRestart(folder: OpenFolder, { pull, main, tip }: { pull: Known; main: string; tip: string }, stay: () => Stay | undefined, runner: Runner): Freshness {
  const git = gitAt(folder.path, runner), { number, head } = pull, { branch } = folder;
  const failed = (why: string) => leftAlone(number, `the branch could not start again from ${main} (${why})`, "Settle that and place the phase again.");
  if (branch === undefined) return failed("this folder is on no branch");
  const before = git.out(["rev-parse", "HEAD"]);
  if (!before.ok) return failed(before.reason);
  const from = joinHistories(git, tip, head, `${main} has PR #${number}`);
  if (!from.ok) return failed(from.reason);
  const later = git.out(["rev-list", "--count", "--no-merges", before.value, `^${from.value}`]);
  if (!later.ok) return failed(later.reason);
  const target = mergeInto(git, before.value, from.value, `Start ${branch} again from ${main} after PR #${number}`);
  if (!target.ok && target.conflicts) return leftAlone(number, `later commits here clash with ${main} in ${previewPaths(target.conflicts)}`, `Claim the phase, then run git merge ${from.value} here and settle them before any other change.`);
  if (!target.ok) return failed(target.reason);
  let kept: Stay | undefined;
  const moved = advance({ path: folder.path, branch }, target.value, () => (kept = stay()), runner);
  if (moved.kind === "moved") return { kind: "restarted", pull: number, main, later: Number(later.value) };
  if (kept) return staysFor(number, kept);
  return failed("why" in moved ? moved.why : "it is somewhere else now");
}

export const restartedText = ({ pull, main, later }: Extract<Freshness, { kind: "restarted" }>): string =>
  `starts again from ${main} after PR #${pull}${later ? `, with the ${later === 1 ? "later commit" : counted(later, "later commit")}` : ""}`;
