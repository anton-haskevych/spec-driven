import { provenIn } from "../core/contains-commit";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { inHub, read } from "../hub/open";
import { pushGateOn } from "../plan/push-hold";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { storedLists } from "../pr/seen-pulls";
import { pullOf } from "../publish/branch-rules";
import { confirmedIn } from "../record/confirmed";
import { phaseFolders } from "../sessions/phase-folders";
import { storedMain } from "../sync/tips";
import { whyCommitsWait, type Leaving } from "../sync/why-commits-wait";
import { fromHub } from "../workspaces/clone-hub";
import { canonicalPath } from "../workspaces/list";

// What origin has, as the sessions of this computer last saw it. Closing judges by this and asks nobody.
export interface OriginSeen {
  // When that was.
  readAt: number;
  // Commits that are on this branch there: its tip in the last look, and what this clone pushed since.
  tipsOf(branch: string): string[];
  // The PR that decides about a branch at this commit. None once the commit has its merge: what came later is new work.
  prOf(branch: string, tip: string | undefined): Result<PrRow | undefined>;
  // The head of the newest PR that brought this branch to the default one, also after the branch went on.
  mergedHeadOf(branch: string): string | undefined;
  // Whether the sender brings these commits to their branch without being asked.
  leavesByItself(commits: Leaving): boolean;
}

interface Times { record: number | null; claims: number | null; main: number | null; prs: number | null; problem: string | null; prsProblem: string | null }

export function originSeen(git: Git, session: string | undefined): Result<OriginSeen> {
  const seen = fromHub(git, (hub, project): Result<OriginSeen> => {
    const found = read(hub, (db) => ({
      times: db.query<Times, [string]>("SELECT record_at AS record, claims_at AS claims, main_at AS main, prs_at AS prs, problem, prs_problem AS prsProblem FROM synced WHERE project = ?").get(project),
      tips: new Map(db.query<{ name: string; tip: string; gone: number | null }, [string]>("SELECT name, tip, gone FROM branches WHERE project = ?").all(project).map(({ name, ...at }) => [name, at])),
      board: confirmedIn(db, project),
    })), lists = storedLists(hub, project), folders = phaseFolders(hub, project);
    if (!found.ok || !lists.ok || !folders.ok) return [found, lists, folders].find((part): part is { ok: false; reason: string } => !part.ok)!;
    const { times, tips, board } = found.value, readAt = Math.min(times?.record ?? 0, times?.claims ?? 0, times?.main ?? 0);
    if (!readAt) return { ok: false, reason: times?.problem ?? "it was not read yet" };
    const pulls = toPrRows(lists.value.open, lists.value.recent).filter(({ fork }) => !fork).toSorted((a, b) => b.number - a.number);
    const ownOf = (branch: string) => pulls.filter((pull) => pull.branch === branch);
    const named = storedMain(hub, project), main = named.ok ? named.value?.name : undefined;
    return { ok: true, value: {
      readAt,
      tipsOf: (branch) => tipsOf(git, branch, tips.get(branch), times?.main ?? 0),
      prOf(branch, tip) {
        return times?.prs ? { ok: true, value: pullOf(ownOf(branch), main, (merge) => tip !== undefined && provenIn(git, tip, merge)) } : { ok: false, reason: times?.prsProblem ?? "it wasn't asked yet" };
      },
      mergedHeadOf: (branch) => ownOf(branch).find(({ state, base }) => state === "MERGED" && (!base || !main || base === main))?.headRefOid,
      leavesByItself(commits) {
        const top = git.out(["rev-parse", "--show-toplevel"]), folder = top.ok ? canonicalPath(top.value) : undefined;
        const row = folders.value.find((each) => each.session === session && each.folder === folder);
        // The hub this was read from is closed by now.
        const waits = row && inHub((now) => ({ ok: true, value: whyCommitsWait(now, project, row, commits, (merge) => provenIn(git, commits.head, merge)) }));
        return waits?.ok === true && waits.value === undefined && !pushGateOn(board)(commits.branch);
      },
    } };
  });
  return seen ?? { ok: false, reason: "this repository has no origin, or its hub can't be read" };
}

// A tracking ref alone proves nothing: it stays when its branch is deleted. One that moved after the last look says that this
// clone pushed there.
function tipsOf(git: Git, branch: string, seen: { tip: string; gone: number | null } | undefined, lookedAt: number): string[] {
  const ref = `refs/remotes/origin/${branch}`, tracked = git.out(["rev-parse", "--verify", "-q", ref]);
  const isHere = seen !== undefined && !seen.gone && git.run(["cat-file", "-e", `${seen.tip}^{commit}`]).code === 0;
  if (!tracked.ok) return isHere ? [seen.tip] : [];
  // Another clone saw a tip that this one lacks. What this one last saw there is before it.
  if (seen && !seen.gone && !isHere) return [ref];
  const moved = git.out(["reflog", "show", "-1", "--date=unix", "--format=%gd", ref]), at = Number(/@\{(\d+)\}/.exec(moved.ok ? moved.value : "")?.[1] ?? 0);
  // Git counts in seconds.
  return [...isHere ? [seen.tip] : [], ...(at + 1) * 1000 > lookedAt ? [ref] : []];
}
