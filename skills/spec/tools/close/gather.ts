import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { ranOutOfTime } from "../core/run";
import { isSpecDocPath } from "../core/spec-folders";
import { prLookup, type GhClient } from "../pr/gh";
import { laneOf, laneSpecBranch, phasesOnBranch, type SpecLayout } from "../pr/groups";
import { originTip, pendingSpecDocs } from "../publish/snapshot";
import { laneTreeFacts } from "../trees/lane-facts";
import type { LaneInfo } from "../trees/prune-rules";
import { commitsNotOn, ownCommitPaths, uncommittedPaths } from "../workspaces/changes";
import type { CloseFacts, Origin, PrFact } from "./verdict";

export const CLOSE_FETCH_TIMEOUT_MS = 5_000;
const NO_REMOTE_REF = /couldn't find remote ref/i;

export interface CloseScope {
  spec: string;
  specDir: string;
  also: readonly string[];
  branch: string;
  defaultBranch: string;
  docs: "main" | "branch";
  layout: SpecLayout;
  lane?: LaneInfo;
}

export interface CloseDeps {
  git: Git;
  gh: GhClient;
}

export function gatherCloseFacts({ git, gh }: CloseDeps, scope: CloseScope): CloseFacts {
  const { branch, defaultBranch, layout } = scope;
  const place = branch === defaultBranch ? "main" : laneOf(layout, branch) === undefined ? "branch" : "lane";
  const origin = fetchOrigin(git, defaultBranch);
  const onOrigin = place !== "main" && fetchedBranch(git, branch);
  const specBranch = place === "lane" ? laneSpecBranch(layout, branch) : undefined;
  const pr = place === "main" ? undefined : prFact(git, gh, specBranch ?? branch, scope);
  const facts: CloseFacts = {
    spec: scope.spec,
    specDir: scope.specDir,
    also: scope.also,
    branch,
    defaultBranch,
    place,
    docs: scope.docs,
    origin,
    uncommitted: uncommittedPaths(git),
    unpushed: unpushed(git, place, excludedRefs(git, scope, { onOrigin, specBranch, pr })),
    ...(pr ? { pr: pr.fact } : {}),
  };
  if (place !== "main" && scope.docs === "main") facts.pendingDocs = pendingDocs(git, defaultBranch);
  if (place === "lane") facts.lane = laneFact(git, scope);
  return facts;
}

function fetchOrigin(git: Git, defaultBranch: string): Origin {
  const fetched = git.run(["fetch", "-q", "origin", defaultBranch], { timeoutMs: CLOSE_FETCH_TIMEOUT_MS });
  if (fetched.code === 0) return { kind: "fresh" };
  const reason = fetched.stderr.trim().split("\n")[0] || `git fetch exited ${fetched.code}`;
  return { kind: ranOutOfTime(fetched) ? "slow" : "offline", reason };
}

// Only this run's fetch says the branch is on origin: a deleted remote branch leaves its tracking ref behind.
function fetchedBranch(git: Git, branch: string): boolean {
  const fetched = git.run(["fetch", "-q", "origin", branch], { timeoutMs: CLOSE_FETCH_TIMEOUT_MS });
  return fetched.code === 0 && !NO_REMOTE_REF.test(fetched.stderr);
}

interface ReadPr {
  fact: PrFact;
  mergedHead?: string;
}

function prFact(git: Git, gh: GhClient, branch: string, scope: CloseScope): ReadPr {
  const lookup = prLookup(gh, branch);
  if (lookup.kind === "failed") return { fact: { kind: "failed", reason: lookup.reason } };
  if (lookup.kind === "none") {
    const phases = phasesOnBranch(scope.layout, branch);
    return { fact: { kind: "none", branch, ...(phases.length > 0 ? { group: { openPhases: phases.filter((p) => !p.done).map((p) => p.id) } } : {}) } };
  }
  const { view } = lookup;
  const state = view.state === "MERGED" ? "merged" : view.state === "CLOSED" ? "closed" : "open";
  const codeAfterMerge = state === "merged" ? codeBeyond(git, view.headRefOid, scope.defaultBranch) : { ok: true as const, value: false };
  const fact: PrFact = { kind: "found", branch, number: view.number, state, base: view.baseRefName, codeAfterMerge };
  return state === "merged" && hasCommit(git, view.headRefOid) ? { fact, mergedHead: view.headRefOid } : { fact };
}

function codeBeyond(git: Git, head: string, defaultBranch: string): Result<boolean> {
  const paths = ownCommitPaths(git, "HEAD", [head, `origin/${defaultBranch}`]);
  return paths.ok ? { ok: true, value: paths.value.some((path) => !isSpecDocPath(path)) } : paths;
}

function hasCommit(git: Git, sha: string): boolean {
  return sha !== "" && git.run(["cat-file", "-e", `${sha}^{commit}`]).code === 0;
}

// A squash merge leaves the branch's commits off main: the merged head is what says they landed.
function excludedRefs(git: Git, scope: CloseScope, on: { onOrigin: boolean; specBranch: string | undefined; pr: ReadPr | undefined }): string[] {
  return [
    `origin/${scope.defaultBranch}`,
    ...(on.onOrigin ? [`origin/${scope.branch}`] : []),
    ...(on.specBranch && hasCommit(git, `origin/${on.specBranch}`) ? [`origin/${on.specBranch}`] : []),
    ...(on.pr?.mergedHead ? [on.pr.mergedHead] : []),
  ];
}

function unpushed(git: Git, place: CloseFacts["place"], excluded: string[]): CloseFacts["unpushed"] {
  const commits = commitsNotOn(git, excluded);
  if (!commits.ok) return commits;
  if (place !== "main" || commits.value === 0) return { ok: true, value: { commits: commits.value, code: [] } };
  const paths = ownCommitPaths(git, "HEAD", excluded);
  return paths.ok ? { ok: true, value: { commits: commits.value, code: paths.value.filter((path) => !isSpecDocPath(path)) } } : paths;
}

function pendingDocs(git: Git, defaultBranch: string): Result<string[]> {
  const main = originTip(git, defaultBranch);
  if (!main.ok) return main;
  const pending = pendingSpecDocs(git, main.value);
  return pending.ok ? { ok: true, value: pending.value.publish } : pending;
}

function laneFact(git: Git, { lane, branch, defaultBranch }: CloseScope): NonNullable<CloseFacts["lane"]> {
  if (!lane?.specBranch) return { ok: false, reason: `the board has no lane entry for ${branch}` };
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const facts = laneTreeFacts(git, { branch, head: head.value }, lane, defaultBranch);
  return { ok: true, value: { specBranch: lane.specBranch, mergedBack: facts.inSpecBranch && facts.onlySpecDocsBeyond } };
}
