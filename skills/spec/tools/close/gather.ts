import { phaseFinished } from "../core/spec-state";
import { gitCommonDir, gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { NETWORK } from "../core/remote-push";
import { ranOutOfTime } from "../core/run";
import { isJournalPath, isSpecDocPath } from "../core/spec-folders";
import { prLookup, type GhClient } from "../pr/gh";
import { laneOf, laneSpecBranch, phasesOnBranch } from "../pr/groups";
import { HELD_COMMITS } from "../publish/held-commits";
import { isUnfinished } from "../publish/publications";
import { originTip, pendingSpecDocs } from "../publish/snapshot";
import { whyItStays } from "../sync/outgoing-commits";
import { laneTreeFacts } from "../trees/lane-facts";
import type { LaneInfo } from "../trees/prune-rules";
import { commitsNotOn, ownCommitPaths, uncommitted } from "../workspaces/changes";
import type { Away, CloseFacts, PrFact, RemoteFacts } from "./facts";
import type { CloseScope, ScopePlan } from "./scope";

export const CLOSE_FETCH_TIMEOUT_MS = 5_000;
const NO_REMOTE_REF = /couldn't find remote ref/i;

export interface CloseDeps {
  git: Git;
  gh: GhClient;
}

export function gatherCloseFacts(deps: CloseDeps, scope: CloseScope): CloseFacts {
  const { spec, specDir, also, branch, defaultBranch, docs, plan } = scope, { git } = deps;
  const lane = plan.ok ? laneOf(plan.value.layout, branch) : undefined;
  const place = branch === defaultBranch ? "main" : lane === undefined ? "branch" : "lane", origin = fetchOrigin(git, defaultBranch);
  const remote = origin.kind !== "fresh" ? origin : !plan.ok ? { kind: "unreadable", reason: plan.reason } as const : remoteFacts(deps, scope, plan.value, place);
  // Last, because asking the remote takes a while and somebody can write here meanwhile.
  return { spec, specDir, also, branch, defaultBranch, docs, place, remote, uncommitted: uncommittedHere(git), unfinishedSave: unfinishedSave(git, branch) };
}

function remoteFacts({ git, gh }: CloseDeps, scope: CloseScope, plan: ScopePlan, place: CloseFacts["place"]): RemoteFacts {
  const { branch, defaultBranch } = scope;
  const onOrigin = place !== "main" && fetchOrigin(git, branch).kind === "fresh";
  const specBranch = place === "lane" ? laneSpecBranch(plan.layout, branch) : undefined;
  const fetchedSpec = specBranch && fetchOrigin(git, specBranch).kind === "fresh" ? specBranch : undefined;
  const pr = place === "main" ? undefined : prFact(git, gh, specBranch ?? branch, { defaultBranch, plan });
  const lane = place === "lane" ? laneFact(git, branch, plan.lane, onOrigin, fetchedSpec) : undefined;
  const phases = phasesOnBranch(plan.layout, branch), isDone = scope.isPlaced && phases.length > 0 && phases.every(phaseFinished);
  return {
    kind: "read",
    ...plan.readWork(),
    board: plan.readBoard(),
    unpushed: unpushed(git, place, excludedRefs(scope, { onOrigin, specBranch: fetchedSpec, pr })),
    ...(pr ? { pr: pr.fact } : {}),
    ...(place !== "main" && scope.docs === "main" ? { pendingDocs: pendingDocs(git, defaultBranch) } : {}),
    ...(lane && { lane }),
    isFolderDone: isDone && (lane ? lane.ok && lane.value.mergedBack : pr?.mergedHead !== undefined && isIn(git, "HEAD", pr.mergedHead)),
  };
}

function unfinishedSave(git: Git, branch: string): Result<boolean> {
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  try { return { ok: true, value: isUnfinished({ commonDir: common.value, branch }) }; }
  catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "the hub can't be read" }; }
}

function uncommittedHere(git: Git): CloseFacts["uncommitted"] {
  const edits = uncommitted(git);
  return edits.ok ? { ok: true, value: edits.value.paths } : edits;
}

// A deleted branch leaves its tracking ref behind. Even a successful fetch by short name can
// leave it stale in a single-branch clone, so refresh exactly the tracking ref we will inspect.
function fetchOrigin(git: Git, branch: string): { kind: "fresh" } | Away {
  const ref = `+refs/heads/${branch}:refs/remotes/origin/${branch}`;
  const fetched = git.run(["fetch", "-q", "--no-tags", "origin", ref], { ...NETWORK, timeoutMs: CLOSE_FETCH_TIMEOUT_MS });
  if (fetched.code === 0 && !NO_REMOTE_REF.test(fetched.stderr)) return { kind: "fresh" };
  const reason = fetched.stderr.trim().split("\n")[0] || `git fetch exited ${fetched.code}`;
  return { kind: ranOutOfTime(fetched) ? "slow" : "offline", reason };
}

interface ReadPr {
  fact: PrFact;
  mergedHead?: string;
}

function prFact(git: Git, gh: GhClient, branch: string, { defaultBranch, plan: { layout, shipped } }: { defaultBranch: string; plan: ScopePlan }): ReadPr {
  const lookup = prLookup(gh, branch);
  if (lookup.kind === "failed") return { fact: { kind: "failed", reason: lookup.reason } };
  if (lookup.kind === "none") {
    const phases = phasesOnBranch(layout, branch);
    return { fact: { kind: "none", branch, ...(phases.length > 0 ? { group: { openPhases: phases.filter((p) => !phaseFinished(p)).map((p) => p.id), ...(phases.every((p) => shipped?.has(p.id)) ? { shipped: true } : {}) } } : {}) } };
  }
  const { view } = lookup;
  const state = view.state === "MERGED" ? "merged" : view.state === "CLOSED" ? "closed" : "open";
  const codeAfterMerge = state === "merged" ? codeBeyond(git, view.headRefOid, defaultBranch) : { ok: true as const, value: false };
  const fact: PrFact = { kind: "found", branch, number: view.number, state, base: view.baseRefName, codeAfterMerge };
  return state === "merged" && hasCommit(git, view.headRefOid) ? { fact, mergedHead: view.headRefOid } : { fact };
}

function codeBeyond(git: Git, head: string, defaultBranch: string): Result<boolean> {
  const paths = ownCommitPaths(git, "HEAD", [head, `refs/remotes/origin/${defaultBranch}`]);
  return paths.ok ? { ok: true, value: paths.value.some((path) => !isSpecDocPath(path)) } : paths;
}

const isIn = (git: Git, commit: string, tip: string): boolean => git.run(["merge-base", "--is-ancestor", commit, tip]).code === 0;

function hasCommit(git: Git, sha: string): boolean {
  return sha !== "" && git.run(["cat-file", "-e", `${sha}^{commit}`]).code === 0;
}

// A squash merge leaves the branch's commits off main: the merged head is what says they landed.
function excludedRefs(scope: CloseScope, on: { onOrigin: boolean; specBranch: string | undefined; pr: ReadPr | undefined }): string[] {
  return [
    `refs/remotes/origin/${scope.defaultBranch}`,
    ...(on.onOrigin ? [`refs/remotes/origin/${scope.branch}`] : []),
    ...(on.specBranch ? [`refs/remotes/origin/${on.specBranch}`] : []),
    ...(on.pr?.mergedHead ? [on.pr.mergedHead] : []),
    HELD_COMMITS,
  ];
}

function unpushed(git: Git, place: CloseFacts["place"], excluded: string[]): RemoteFacts["unpushed"] {
  const commits = commitsNotOn(git, excluded);
  if (!commits.ok) return commits;
  if (commits.value === 0) return { ok: true, value: { commits: 0, code: [] } };
  const head = git.out(["rev-parse", "HEAD"]), held = head.ok ? whyItStays(git, head.value, { runsHooks: true })?.what : head.reason;
  if (held !== undefined || place !== "main") return { ok: true, value: { commits: commits.value, code: [], ...(held !== undefined && { held }) } };
  const paths = ownCommitPaths(git, "HEAD", excluded);
  if (!paths.ok) return paths;
  if (paths.value.length > 0 && paths.value.every(isJournalPath)) return { ok: true, value: { commits: 0, code: [], journals: paths.value } };
  return { ok: true, value: { commits: commits.value, code: paths.value.filter((path) => !isSpecDocPath(path)) } };
}

function pendingDocs(git: Git, defaultBranch: string): Result<string[]> {
  const main = originTip(git, defaultBranch);
  if (!main.ok) return main;
  const pending = pendingSpecDocs(git, main.value);
  return pending.ok ? { ok: true, value: [...pending.value.publish, ...pending.value.deleted] } : pending;
}

function laneFact(git: Git, branch: string, lane: LaneInfo | undefined, onOrigin: boolean, fetchedSpec?: string): NonNullable<RemoteFacts["lane"]> {
  if (!lane?.specBranch) return { ok: false, reason: `the board has no lane entry for ${branch}` };
  if (!onOrigin || fetchedSpec !== lane.specBranch) return { ok: false, reason: `couldn't verify origin/${!onOrigin ? branch : lane.specBranch}` };
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const shared = "refs/remotes/origin/" + lane.specBranch;
  const { published } = laneTreeFacts(git, { branch, head: head.value }, lane, shared);
  if (published) return { ok: true, value: { specBranch: lane.specBranch, mergedBack: true, isMergedUp: true } };
  const { code, stderr } = git.run(["merge-base", "--is-ancestor", shared, "HEAD"]);
  if (code > 1) return { ok: false, reason: gitFailureReason(stderr) };
  return { ok: true, value: { specBranch: lane.specBranch, mergedBack: false, isMergedUp: code === 0 } };
}
