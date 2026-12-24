import { existsSync } from "node:fs";
import { join, sep } from "node:path";
import { repoName } from "../board/load";
import { heldClaims } from "../claims/held";
import { gitAt, gitCommonDir, gitFailureReason, type Git } from "../core/git";
import { isRecord, numberField, stringField } from "../core/frontmatter";
import type { Result } from "../core/result";
import { defaultBranch, ranOutOfTime, runAll, type AsyncRunner } from "../core/run";
import { loadMainline } from "../mainline/load";
import { GH_TIMEOUT_MS } from "../pr/gh-lists";
import { sourceProblem } from "../plan/read-plans";
import { aboutSpec, sendFirst } from "../plan/send-first";
import { specLayout } from "../pr/groups";
import { parseJson } from "../core/json";
import type { LiveSession } from "../sessions/live";
import { ownSessionId } from "../sessions/own";
import { canonicalPath, loadWorkspaces, type Workspace } from "../workspaces/list";
import { ownerOf } from "../workspaces/owner";
import { treeOccupant } from "./find";
import type { PlaceDeps } from "./place";
import { PLACE_FETCH_TIMEOUT_MS } from "./place";
import { fullCommit } from "../core/commit";
import { NETWORK } from "../core/remote-push";
import { pinDefault } from "../publish/snapshot";
import { laneTreeFacts } from "./lane-facts";
import { recordedTreeRoot } from "./local-settings";
import { pruneSessions } from "./prune-guard";
import { finishedWork, laneBranches, pruneCandidates, type LaneInfo, type MergedHead, type PruneCandidate, type TreeFacts } from "./prune-rules";
import { strayFolders } from "./strays";
import { READ_LIMIT_MS, readIndexForRemoval } from "./uncommitted";

export type PruneDeps = PlaceDeps;

const OWN_COMMIT = /^(commit|cherry-pick|revert)\b|^merge .*: Merge made/;

export interface PruneReport {
  candidates: PruneCandidate[];
  // Folders beside the trees that git doesn't list as worktrees; never removed.
  strays: string[];
  // Why PR merges weren't checked; then only trees already in base are listed.
  prsUnchecked?: string;
  // Why open sessions couldn't be read; then every tree is kept.
  sessionsUnread?: string;
}

const SCAN_CONCURRENCY = 8;
const MERGED_PR_LIMIT = "200";

// Only finished work: of one spec, or of all of them.
export interface PruneScope { spec?: string }

// Without a scope also branches that are no spec's.
export async function findPrunable(projectDir: string, deps: PruneDeps, scope?: PruneScope): Promise<Result<PruneReport>> {
  const spec = scope?.spec;
  const git = gitAt(projectDir, deps.runner);
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return { ok: false, reason: "no default branch (origin/HEAD is unset and gh did not answer)" };
  const worktrees = loadWorkspaces(git);
  if (!worktrees.ok) return worktrees;
  if (spec) await sendFirst(git, {}, aboutSpec(spec));
  const main = await loadMainline(git, branch, { from: "origin", timeoutMs: PLACE_FETCH_TIMEOUT_MS, now: new Date() });
  if (!main.ok) return main;
  const { states, nodes, plans, base, duplicates, settings } = main.value;
  const layouts = new Map([...states].map(([name, state]) => [name, specLayout(state, nodes.get(name)?.specBranch)]));
  if (base.fetch === "local" || !base.fetch.ok)
    return { ok: false, reason: "cannot verify the published default branch, every tree kept" };
  const isSure = (name: string) => !duplicates.includes(name) && states.get(name)?.hasProgress === true && !sourceProblem(projectDir, plans, name);
  if (scope && ((spec && !isSure(spec)) || (settings.board.record && (plans.record.kind !== "read" || !plans.record.live)))) {
    return { ok: false, reason: `cannot verify current cleanup scope for ${spec ?? "the finished specs"}, every tree kept` };
  }
  const isFinished = finishedWork(layouts, plans.prs), listed = mergedHeads(projectDir, deps.asyncRunner);
  const inScope = ({ branch }: Workspace) => {
    if (!branch) return !scope;
    const { isKnown, spec: owner } = isFinished(branch);
    return owner === undefined ? !scope && !isKnown : !scope || (spec ? owner === spec : isSure(owner));
  };
  const eligible = worktrees.value.filter((tree) => tree.isMain || inScope(tree));
  const sessions = pruneSessions(deps, await deps.codexSessions?.());
  const facts = await treeFacts(git, eligible, base.sha, projectDir, { sessions, deps });
  const lanes = laneBranches(layouts, plans.prs);
  const prs = await listed;
  const tips = new Map<string, string | undefined>();
  const published = (lane: LaneInfo) => {
    if (lane.mergedPr !== undefined) {
      // After a squash, each lane inherits the final PR number. Verify its
      // actual merged commit graph even when the integration ref is gone.
      const head = prs.ok && [...prs.value.values()].flat().find(p => p.number === lane.mergedPr)?.head;
      return head && fullCommit(head) ? head : undefined;
    }
    if (!lane.specBranch) return;
    if (!tips.has(lane.specBranch)) {
      const tip = pinDefault(git, lane.specBranch, NETWORK);
      tips.set(lane.specBranch, tip.ok ? tip.value : undefined);
    }
    return tips.get(lane.specBranch);
  };
  const withLanes = facts.map(tree => withLaneFacts(git, tree, lanes, published));
  const candidates = pruneCandidates(withLanes, prs.ok ? prs.value : undefined, branch);
  return { ok: true, value: { candidates, strays: strayFolders(worktrees.value), ...(prs.ok ? {} : { prsUnchecked: prs.reason }), ...(sessions.ok ? {} : { sessionsUnread: sessions.reason }) } };
}

export interface PruneOutcome {
  path: string;
  branch?: string;
  // Why the tree is still there; unset when it was removed.
  kept?: string;
  // Why its branch is still there after the tree went.
  branchKept?: string;
  protected?: boolean;
  // Somebody was given the folder a moment ago.
  isGiven?: true;
  indexKept?: boolean;
}

// Deleting a big tree takes a while, and a removal stopped halfway leaves a tree that reads as edited.
const REMOVE_LIMIT_MS = 5 * 60_000;

export function applyPrune(git: Git, candidates: readonly PruneCandidate[], beforeChange: (candidate: PruneCandidate, action: "remove" | "delete-branch") => string | undefined,
  turnOn: (path: string) => Result<(() => void) | undefined>): PruneOutcome[] {
  let refusal: string | undefined;
  return candidates.map((candidate) => {
    const turn = refusal ? undefined : turnOn(candidate.path);
    if (turn && !turn.ok) refusal = "prune stopped: " + turn.reason;
    if (turn?.ok && !turn.value) return { ...named(candidate), kept: "somebody was just given it", isGiven: true };
    try { return remove(candidate); } finally { if (turn?.ok) turn.value?.(); }
  });

  function remove(candidate: PruneCandidate): PruneOutcome {
    const { path, branch } = candidate;
    const kept = (reason: string): PruneOutcome => ({ ...named(candidate), kept: reason });
    const slow = (doing: string) => `prune stopped: Git did not finish ${doing}`;
    const index = refusal ? undefined : readIndexForRemoval(git, path);
    if (index === "timed out") refusal = slow("reading the index of " + path);
    refusal ??= beforeChange(candidate, "remove");
    if (refusal) return { path, branch, kept: refusal, protected: true };
    if (index !== "safe") return { path, branch, kept: "index may hide edits or could not be verified", indexKept: true };
    const removed = git.run(["worktree", "remove", path], { timeoutMs: REMOVE_LIMIT_MS });
    if (ranOutOfTime(removed)) return { ...kept(refusal = slow("removing " + path)), protected: true };
    if (removed.code !== 0) return kept("git worktree failed: " + (gitFailureReason(removed.stderr) || "exit " + removed.code));
    if (!branch) return { path };
    refusal = beforeChange(candidate, "delete-branch");
    if (refusal) return { path, branch, branchKept: refusal, protected: true };
    // A push or a commit can advance the branch after the guard read it.
    const deleted = git.run(["update-ref", "--no-deref", "-d", "refs/heads/" + branch, candidate.head], { timeoutMs: READ_LIMIT_MS });
    if (ranOutOfTime(deleted)) return { path, branch, branchKept: refusal = slow("deleting branch " + branch), protected: true };
    return deleted.code === 0 ? { path, branch } : { path, branch, branchKept: "git update-ref failed: " + (gitFailureReason(deleted.stderr) || "exit " + deleted.code) };
  }
}

const named = ({ path, branch }: PruneCandidate) => ({ path, ...(branch && { branch }) });

async function treeFacts(git: Git, worktrees: readonly Workspace[], baseSha: string, projectDir: string, around: { sessions: Result<LiveSession[]>; deps: PruneDeps }): Promise<TreeFacts[]> {
  const { sessions, deps } = around;
  const paths = worktrees.map((worktree) => worktree.path);
  const here = ownerOf(canonicalPath(projectDir), paths);
  const eligible = worktrees.filter((worktree) => !worktree.isMain && !worktree.prunable && worktree.path !== here && existsSync(worktree.path));
  const jobs = eligible.map((worktree) => ({ argv: ["git", "--no-replace-objects", "merge-base", "--is-ancestor", worktree.head, baseSha], options: { cwd: projectDir } }));
  const results = await runAll(deps.asyncRunner, jobs, SCAN_CONCURRENCY);
  const root = placementRoot(git, deps.home);
  const upstreams = branchUpstreams(git);
  const claims = heldClaims(git, { own: ownSessionId(deps.env), sessions, baseStates: new Map() });
  const view = { sessions, claims, worktreePaths: paths };
  // A closed claim's phase is still pending in that tree; placement would hand it to the next session.
  const pending = new Map(claims.filter(({ status }) => status === "closed").map(({ claim }) => [claim.workspace, `pending ${claim.spec} ${claim.phase}`]));
  return eligible.map((worktree, index) => {
    const busy = treeOccupant(worktree.path, view) ?? pending.get(worktree.path);
    const inBase = results[index]?.code === 0;
    const placed = root !== undefined && isInside(canonicalPath(worktree.path), root);
    const carriesWork = inBase && placed && carriesOwnWork(gitAt(worktree.path, deps.runner), worktree, upstreams);
    return { worktree, inBase, placed, carriesWork, ...(busy ? { busy } : {}) };
  });
}

export function placementRoot(git: Git, home: string): string | undefined {
  const commonDir = gitCommonDir(git);
  if (!commonDir.ok) return undefined;
  return canonicalPath(recordedTreeRoot(commonDir.value, home) ?? join(home, "claude-worktrees", repoName(commonDir.value)));
}

// Prune leaves folders alone that other tools made.
export function isPlacedTree(git: Git, home: string, path: string): boolean {
  const root = placementRoot(git, home);
  return root !== undefined && isInside(canonicalPath(path), root);
}

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(root + sep);
}

function branchUpstreams(git: Git): Map<string, string> {
  const listed = git.out(["for-each-ref", "--format=%(refname:short)%09%(upstream:short)", "refs/heads/"]);
  const pairs = listed.ok ? listed.value.split("\n").map((line) => line.split("\t")) : [];
  return new Map(pairs.filter(([branch, upstream]) => branch && upstream).map(([branch, upstream]) => [branch as string, upstream as string]));
}

export function carriesOwnWork(tree: Git, worktree: Workspace, upstreams: ReadonlyMap<string, string> = branchUpstreams(tree)): boolean {
  const { branch } = worktree;
  if (branch && upstreams.get(branch)?.endsWith(`/${branch}`)) return true;
  const reflog = tree.out(["reflog", "show", "--format=%gs", branch ? `refs/heads/${branch}` : "HEAD"]);
  return reflog.ok && reflog.value.split("\n").some((subject) => OWN_COMMIT.test(subject));
}

function withLaneFacts(git: Git, tree: TreeFacts, lanes: ReadonlyMap<string, LaneInfo>, published: (lane: LaneInfo) => string | undefined): TreeFacts {
  const { branch, head } = tree.worktree;
  const lane = branch && tree.placed && !tree.busy ? lanes.get(branch) : undefined;
  return lane && branch ? { ...tree, lane: laneTreeFacts(git, { branch, head }, lane, tree.inBase || lane.laneOpen ? undefined : published(lane)) } : tree;
}

async function mergedHeads(cwd: string, runner: AsyncRunner): Promise<Result<Map<string, MergedHead[]>>> {
  const listed = await runner.run(["gh", "pr", "list", "--state", "merged", "--limit", MERGED_PR_LIMIT, "--json", "number,headRefName,headRefOid"], { cwd, timeoutMs: GH_TIMEOUT_MS });
  const value = listed.code === 0 ? parseJson(listed.stdout) : undefined;
  if (!Array.isArray(value)) return { ok: false, reason: listed.stderr.trim().split("\n")[0] || "gh pr list gave no usable output" };
  const heads = new Map<string, MergedHead[]>();
  for (const record of value.filter(isRecord)) {
    const [branch, head, number] = [stringField(record, "headRefName"), stringField(record, "headRefOid"), numberField(record, "number")];
    if (branch && head && number !== undefined) heads.set(branch, [...(heads.get(branch) ?? []), { number, head }]);
  }
  return { ok: true, value: heads };
}
