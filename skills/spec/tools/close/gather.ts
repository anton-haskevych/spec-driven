import { phaseFinished } from "../core/spec-state";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { NETWORK } from "../core/remote-push";
import { ranOutOfTime } from "../core/run";
import { isSpecDocPath } from "../core/spec-folders";
import { prLookup, type GhClient } from "../pr/gh";
import { laneOf, laneSpecBranch, phasesOnBranch, type SpecLayout } from "../pr/groups";
import { HELD_COMMITS } from "../publish/held-commits";
import { originTip, pendingSpecDocs } from "../publish/snapshot";
import { laneTreeFacts } from "../trees/lane-facts";
import type { LaneInfo } from "../trees/prune-rules";
import { commitsNotOn, ownCommitPaths, uncommitted } from "../workspaces/changes";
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
  // Finished phases an earlier PR carried.
  shipped?: ReadonlySet<string>;
  readBoard(): CloseFacts["board"];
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
  const onOrigin = place !== "main" && fetchOrigin(git, branch).kind === "fresh";
  const specBranch = place === "lane" ? laneSpecBranch(layout, branch) : undefined;
  const fetchedSpec = specBranch && fetchOrigin(git, specBranch).kind === "fresh" ? specBranch : undefined;
  const pr = place === "main" ? undefined : prFact(git, gh, specBranch ?? branch, scope);
  return {
    spec: scope.spec,
    specDir: scope.specDir,
    also: scope.also,
    branch,
    defaultBranch,
    place,
    docs: scope.docs,
    origin,
    board: scope.readBoard(),
    uncommitted: uncommittedHere(git),
    unpushed: unpushed(git, place, excludedRefs(scope, { onOrigin, specBranch: fetchedSpec, pr })),
    ...(pr ? { pr: pr.fact } : {}),
    ...(place !== "main" && scope.docs === "main" ? { pendingDocs: pendingDocs(git, defaultBranch) } : {}),
    ...(place === "lane" ? { lane: laneFact(git, scope, onOrigin, fetchedSpec) } : {}),
  };
}

function uncommittedHere(git: Git): CloseFacts["uncommitted"] {
  const edits = uncommitted(git);
  return edits.ok ? { ok: true, value: edits.value.paths } : edits;
}

// A deleted branch leaves its tracking ref behind. Even a successful fetch by short name can
// leave it stale in a single-branch clone, so refresh exactly the tracking ref we will inspect.
function fetchOrigin(git: Git, branch: string): Origin {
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

function prFact(git: Git, gh: GhClient, branch: string, scope: CloseScope): ReadPr {
  const lookup = prLookup(gh, branch);
  if (lookup.kind === "failed") return { fact: { kind: "failed", reason: lookup.reason } };
  if (lookup.kind === "none") {
    const phases = phasesOnBranch(scope.layout, branch);
    return { fact: { kind: "none", branch, ...(phases.length > 0 ? { group: { openPhases: phases.filter((p) => !phaseFinished(p)).map((p) => p.id), ...(phases.every((p) => scope.shipped?.has(p.id)) ? { shipped: true } : {}) } } : {}) } };
  }
  const { view } = lookup;
  const state = view.state === "MERGED" ? "merged" : view.state === "CLOSED" ? "closed" : "open";
  const codeAfterMerge = state === "merged" ? codeBeyond(git, view.headRefOid, scope.defaultBranch) : { ok: true as const, value: false };
  const fact: PrFact = { kind: "found", branch, number: view.number, state, base: view.baseRefName, codeAfterMerge };
  return state === "merged" && hasCommit(git, view.headRefOid) ? { fact, mergedHead: view.headRefOid } : { fact };
}

function codeBeyond(git: Git, head: string, defaultBranch: string): Result<boolean> {
  const paths = ownCommitPaths(git, "HEAD", [head, `refs/remotes/origin/${defaultBranch}`]);
  return paths.ok ? { ok: true, value: paths.value.some((path) => !isSpecDocPath(path)) } : paths;
}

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
  return pending.ok ? { ok: true, value: [...pending.value.publish, ...pending.value.deleted] } : pending;
}

function laneFact(git: Git, { lane, branch }: CloseScope, onOrigin: boolean, fetchedSpec?: string): NonNullable<CloseFacts["lane"]> {
  if (!lane?.specBranch) return { ok: false, reason: `the board has no lane entry for ${branch}` };
  if (!onOrigin || fetchedSpec !== lane.specBranch) return { ok: false, reason: `couldn't verify origin/${!onOrigin ? branch : lane.specBranch}` };
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const facts = laneTreeFacts(git, { branch, head: head.value }, lane, "refs/remotes/origin/" + lane.specBranch);
  return { ok: true, value: { specBranch: lane.specBranch, mergedBack: facts.published } };
}
