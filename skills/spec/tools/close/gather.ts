import { originTip } from "../core/local-commits";
import { phaseFinished } from "../core/spec-state";
import { gitCommonDir, gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { isJournalPath, isSpecDocPath } from "../core/spec-folders";
import { laneOf, laneSpecBranch, phasesOnBranch } from "../pr/groups";
import { HELD_COMMITS } from "../publish/held-commits";
import { isUnfinished } from "../publish/publications";
import { afterQueued, pendingFor } from "../publish/doc-queue";
import { documentDelta } from "../publish/doc-receipts";
import { verifyCompanions } from "../publish/scoped-docs";
import { requireValue } from "../publish/save-scope";
import { pendingSpecDocs } from "../publish/snapshot";
import { whyItStays } from "../sync/outgoing-commits";
import { laneTreeFacts } from "../trees/lane-facts";
import type { LaneInfo } from "../trees/prune-rules";
import { commitsNotOn, ownCommitPaths, uncommitted } from "../workspaces/changes";
import type { CloseFacts, PrFact, RemoteFacts } from "./facts";
import type { OriginSeen } from "./origin-seen";
import type { CloseScope, ScopePlan } from "./scope";

export interface CloseDeps {
  git: Git;
  origin: Result<OriginSeen>;
}

export function gatherCloseFacts(deps: CloseDeps, scope: CloseScope): CloseFacts {
  const { spec, specDir, also, branch, defaultBranch, docs, plan } = scope, { git, origin } = deps;
  const lane = plan.ok ? laneOf(plan.value.layout, branch) : undefined;
  const place = branch === defaultBranch ? "main" : lane === undefined ? "branch" : "lane";
  const remote = !origin.ok ? { kind: "offline", reason: origin.reason } as const : !plan.ok ? { kind: "unreadable", reason: plan.reason } as const : remoteFacts(git, origin.value, scope, plan.value, place);
  // Last, because the rest takes a while and somebody can write here meanwhile.
  return { spec, specDir, also, branch, defaultBranch, docs, place, remote, uncommitted: uncommittedHere(git), unfinishedSave: unfinishedSave(git, scope) };
}

function remoteFacts(git: Git, origin: OriginSeen, scope: CloseScope, plan: ScopePlan, place: CloseFacts["place"]): RemoteFacts {
  const { branch, defaultBranch } = scope;
  const onOrigin = place === "main" ? [] : origin.tipsOf(branch);
  const specBranch = place === "lane" ? laneSpecBranch(plan.layout, branch) : undefined;
  // A setup or check phase has a branch that no PR carries.
  const isOwnPlace = [...plan.layout.ownPlaces.values()].some((own) => own.branch === branch);
  const shared = specBranch === undefined ? [] : origin.tipsOf(specBranch);
  const carrier = specBranch === undefined ? { branch, tip: "HEAD" } : { branch: specBranch, tip: shared.at(-1) };
  const pr = place === "main" || isOwnPlace ? undefined : prFact(git, origin, carrier, { defaultBranch, plan });
  const lane = place === "lane" ? laneFact(git, branch, plan.lane, onOrigin.length > 0, shared.at(-1)) : undefined;
  const phases = phasesOnBranch(plan.layout, branch), isDone = scope.isPlaced && phases.length > 0 && phases.every(phaseFinished);
  return {
    kind: "read",
    readAt: origin.readAt,
    ...plan.readWork(),
    unpushed: unpushed(git, scope, place, { origin, excluded: excludedRefs(scope, [...onOrigin, ...shared], pr) }),
    ...(pr ? { pr: pr.fact } : {}),
    ...(scope.docs === "main" ? (place === "main" ? pendingHere(git, scope) : { pendingDocs: pendingDocs(git, defaultBranch) }) : {}),
    ...(lane && { lane }),
    // Late, so that a change that was saved meanwhile is seen.
    board: plan.readBoard(),
    isFolderDone: isDone && (lane ? lane.ok && lane.value.mergedBack : pr?.mergedHead !== undefined && isIn(git, "HEAD", pr.mergedHead)),
  };
}

function unfinishedSave(git: Git, { branch, defaultBranch, specDir, also, docs }: CloseScope): Result<boolean> {
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  const owns = branch === defaultBranch && docs === "main" ? (path: string) => path.startsWith(specDir) || also.includes(path) : undefined;
  try { return { ok: true, value: isUnfinished({ commonDir: common.value, branch }, owns) }; }
  catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "the hub can't be read" }; }
}

function uncommittedHere(git: Git): CloseFacts["uncommitted"] {
  const edits = uncommitted(git);
  return edits.ok ? { ok: true, value: edits.value.paths } : edits;
}

const trackingRef = (branch: string) => `refs/remotes/origin/${branch}`;

interface ReadPr {
  fact: PrFact;
  mergedHead?: string;
}

interface Carrier { branch: string; tip: string | undefined }
interface PrScope { defaultBranch: string; plan: ScopePlan }

function prFact(git: Git, origin: OriginSeen, { branch, tip }: Carrier, scope: PrScope): ReadPr {
  const seen = origin.prOf(branch, tip), { defaultBranch } = scope;
  if (!seen.ok) return { fact: { kind: "failed", reason: seen.reason } };
  const head = origin.mergedHeadOf(branch), mergedHead = head !== undefined && hasCommit(git, head) ? { mergedHead: head } : {};
  const { value: pull } = seen;
  if (!pull) return { fact: noPull(git, branch, head, scope), ...mergedHead };
  const state = pull.state === "MERGED" ? "merged" : pull.state === "CLOSED" ? "closed" : "open";
  const codeAfterMerge = state === "merged" ? codeBeyond(git, pull.headRefOid ?? "", defaultBranch) : { ok: true as const, value: false };
  return { fact: { kind: "found", branch, number: pull.number, state, base: pull.base ?? defaultBranch, codeAfterMerge }, ...mergedHead };
}

// `merged`: the head of the PR that went to the default branch before this work. Without code of its own nothing waits for a PR,
// also on a branch that only work without code uses, which is in no group.
function noPull(git: Git, branch: string, merged: string | undefined, { defaultBranch, plan: { layout, shipped } }: PrScope): PrFact {
  const phases = phasesOnBranch(layout, branch), beyond = merged === undefined ? undefined : codeBeyond(git, merged, defaultBranch);
  const isOver = beyond?.ok === true && !beyond.value;
  if (phases.length === 0 && !isOver) return { kind: "none", branch };
  const isShipped = phases.every((phase) => shipped?.has(phase.id)) && (beyond === undefined || isOver);
  return { kind: "none", branch, group: { openPhases: phases.filter((phase) => !phaseFinished(phase)).map(({ id }) => id), ...(isShipped && { shipped: true }) } };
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
function excludedRefs(scope: CloseScope, onOrigin: readonly string[], pr: ReadPr | undefined): string[] {
  return [
    trackingRef(scope.defaultBranch),
    ...onOrigin,
    ...(pr?.mergedHead ? [pr.mergedHead] : []),
    HELD_COMMITS,
  ];
}

function pendingHere(git: Git, { branch, specDir, also }: CloseScope): Pick<RemoteFacts, "pendingDocs" | "publishing"> {
  try {
    const tip = requireValue(originTip(git, branch));
    const source = requireValue(git.out(["rev-parse", "HEAD"]));
    const base = requireValue(git.out(["--no-replace-objects", "merge-base", source, tip]));
    const owns = (path: string) => path.startsWith(specDir) || also.includes(path);
    const rows = pendingFor(git, branch, owns);
    const held = rows.find(row => row.held);
    if (held) throw Error(held.reason ?? "publication held");
    const delta = afterQueued(git, documentDelta(git, branch, tip, source, base, owns), rows, owns);
    verifyCompanions(git, delta, [...also]);
    return { pendingDocs: { ok: true, value: delta.paths }, ...(rows.length && { publishing: rows.map(r => r.id) }) };
  } catch (error) {
    return { pendingDocs: { ok: false, reason: error instanceof Error ? error.message : "cannot verify publication" } };
  }
}

function unpushed(git: Git, { branch, docs }: CloseScope, place: CloseFacts["place"], { origin, excluded }: { origin: OriginSeen; excluded: string[] }): RemoteFacts["unpushed"] {
  if (place === "main" && docs === "main") return { ok: true, value: { commits: 0, code: [] } };
  const commits = commitsNotOn(git, excluded);
  if (!commits.ok) return commits;
  if (commits.value === 0) return { ok: true, value: { commits: 0, code: [] } };
  const head = git.out(["rev-parse", "HEAD"]), held = head.ok ? whyItStays(git, head.value, { runsHooks: true })?.what : head.reason;
  if (held !== undefined) return { ok: true, value: { commits: commits.value, code: [], held } };
  if (place !== "main") {
    // The sender runs no hooks of the project, so it leaves more to a person than a push that somebody asks for.
    const stays = head.ok ? whyItStays(git, head.value) : undefined;
    return { ok: true, value: { commits: commits.value, code: [], ...(head.ok && origin.leavesByItself({ branch, head: head.value, ...(stays && { held: stays }) }) && { leaves: head.value }) } };
  }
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

// `shared`: the newest commit that is known to be on the shared branch.
function laneFact(git: Git, branch: string, lane: LaneInfo | undefined, onOrigin: boolean, shared?: string): NonNullable<RemoteFacts["lane"]> {
  if (!lane?.specBranch) return { ok: false, reason: `the board has no lane entry for ${branch}` };
  if (!onOrigin || shared === undefined) return { ok: false, reason: `couldn't verify origin/${!onOrigin ? branch : lane.specBranch}` };
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const { published } = laneTreeFacts(git, { branch, head: head.value }, lane, shared);
  if (published) return { ok: true, value: { specBranch: lane.specBranch, mergedBack: true, isMergedUp: true } };
  const { code, stderr } = git.run(["merge-base", "--is-ancestor", shared, "HEAD"]);
  if (code > 1) return { ok: false, reason: gitFailureReason(stderr) };
  return { ok: true, value: { specBranch: lane.specBranch, mergedBack: false, isMergedUp: code === 0 } };
}
