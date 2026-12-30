import { counted } from "../core/counted";
import { gitAt, type Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { Runner } from "../core/run";
import { uncommitted } from "../workspaces/changes";
import { loadWorkspaces } from "../workspaces/list";
import { NOT_HERE } from "./listed-branches";
import type { OriginTips } from "./origin-branches";

export interface KeptWork {
  branch: string;
  // Commits here or on origin that the new integration branch lacks.
  commits: number;
  unsaved: number;
  unread?: string;
}

// Continuing touches none of these branches, so one that can't be read is reported like any other.
export function readKeptWork(git: Git, runner: Runner, branches: readonly string[], next: string, origin: Pick<OriginTips, "tips">): KeptWork[] {
  const trees = loadWorkspaces(git), listed = origin.tips(branches.map((branch) => `refs/heads/${branch}`));
  return branches.map((branch) => {
    const published = listed.ok ? listed.value.get(`refs/heads/${branch}`) : undefined;
    const isHere = published === undefined || hasCommit(git, published);
    const local = git.out(["rev-parse", "--verify", "-q", `refs/heads/${branch}`]);
    const tips = [isHere ? published : undefined, local.ok ? local.value : undefined].filter((tip) => !!tip) as string[];
    const ahead = tips.length ? git.out(["--no-replace-objects", "rev-list", "--count", ...tips, `^${next}`]) : { ok: true as const, value: "0" };
    const tree = trees.ok ? trees.value.find((each) => each.branch === branch && !each.prunable) : undefined;
    const edits = tree && uncommitted(gitAt(tree.path, runner));
    const unread = !listed.ok ? listed.reason : !isHere ? NOT_HERE : !ahead.ok ? ahead.reason : !trees.ok ? trees.reason : edits && !edits.ok ? edits.reason : undefined;
    return { branch, commits: ahead.ok ? Number(ahead.value) : 0, unsaved: edits?.ok ? edits.value.paths.length : 0, ...(unread ? { unread } : {}) };
  });
}

export function keptWorkLines({ lanes, shipped }: { lanes: readonly KeptWork[]; shipped?: { number: number; branch: readonly KeptWork[] } }): string[] {
  const own = lanes.flatMap(describe);
  const late = shipped?.branch.flatMap(describe) ?? [];
  return [
    ...(own.length ? [`Kept as they are: ${own.join(", ")}. The next worker of each brings the new branch in with merge-back.`] : []),
    ...(late.length ? [`Not in PR #${shipped?.number}: ${late.join(", ")}. If it still matters, bring it into a lane.`] : []),
  ];
}

function describe({ branch, commits, unsaved, unread }: KeptWork): string[] {
  const facts = [...(commits ? [counted(commits, "commit")] : []), ...(unsaved ? [counted(unsaved, "unsaved file")] : []), ...(unread ? [`not fully read: ${unread}`] : [])];
  return facts.length ? [`${branch} (${facts.join(", ")})`] : [];
}
