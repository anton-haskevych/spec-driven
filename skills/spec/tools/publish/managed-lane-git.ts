import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import { claimRef } from "../claims/remote-payload";
import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { staleSpecLease } from "./lane-rejection";
import type { LaneReview } from "./managed-lane";
import type { LaneRequest, LaneScope } from "./managed-lane-scope";

export interface LaneTips {
  lane: string | null;
  spec: string;
  main: string;
}

const heads = (branch: string) => "refs/heads/" + branch;
const invalid = { ok: false, reason: "origin lane, spec, default branch, board or claim changed or unavailable" } as const;

export function laneTips(git: Git, scope: LaneScope, request: LaneRequest): Result<LaneTips> {
  const laneRef = heads(scope.branch);
  const specRef = heads(scope.specBranch);
  const mainRef = heads(scope.defaultBranch);
  const claim = claimRef(request.spec, request.phase);
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", mainRef, specRef, laneRef, RECORD_REF, claim], NETWORK);
  if (!listed.ok) return invalid;
  const lines = listed.value.split("\n");
  const tip = (ref: string) => lines.find((line) => line.endsWith("\t" + ref))?.split("\t")[0];
  const main = tip(mainRef);
  const spec = tip(specRef);
  const lane = tip(laneRef) ?? null;
  const wanted = [
    "ref: " + mainRef + "\tHEAD", main + "\tHEAD", main + "\t" + mainRef, spec + "\t" + specRef,
    request.recordHead + "\t" + RECORD_REF, request.expected.remote?.sha + "\t" + claim,
    ...(lane ? [lane + "\t" + laneRef] : []),
  ];
  if (!main || !spec || ![spec, main, ...(lane ? [lane] : [])].every(validClaimSha) ||
    !isDeepStrictEqual(lines.sort(), wanted.sort())) return invalid;
  return { ok: true, value: { main, spec, lane } };
}

export function contains(git: Git, head: string, ancestor: string): boolean {
  return validClaimSha(head) && validClaimSha(ancestor) &&
    git.out(["--no-replace-objects", "merge-base", "--is-ancestor", ancestor, head]).ok;
}

export function fetchLane(git: Git, scope: LaneScope, tips: LaneTips, head: string): Result<true> {
  const branches = [scope.specBranch, scope.defaultBranch, ...(tips.lane ? [scope.branch] : [])];
  const fetched = git.out(["fetch", "-q", "--no-tags", "--no-write-fetch-head", "--refmap=", "origin", ...branches.map(heads)], NETWORK);
  if (!fetched.ok) return fetched;
  if (![tips.spec, tips.main, head].every((sha) => contains(git, sha, scope.cutFrom)) ||
    (tips.lane && !contains(git, head, tips.lane))) return { ok: false, reason: "lane diverged or spec cut not verified" };
  return { ok: true, value: true };
}

export function laneGates(git: Git, request: LaneRequest, tips: LaneTips, scope: LaneScope): Result<string[]> {
  const text = git.out(["--no-replace-objects", "show", tips.main + ":" + SETTINGS_FILE]);
  if (!text.ok) return text;
  const { settings, problems } = parseSettings(text.value);
  if (problems.length || settings.docs !== request.docs || !settings.board.record ||
    !git.out(["--no-replace-objects", "diff", "--quiet", tips.main, request.head, "--", SETTINGS_FILE]).ok) {
    return { ok: false, reason: "project policy differs from origin" };
  }
  const log = git.run(["--no-replace-objects", "log", "--cc", "--format=", "--no-renames", "--name-only", "-z",
    request.head, "--not", tips.main, tips.spec]);
  if (log.code || log.stdout.split("\0").some((path) => isSpecDocPath(path) && !path.startsWith(scope.specDir))) {
    return { ok: false, reason: "lane contains unverified or unrelated spec changes" };
  }
  const { afterMergeMain, perCommit } = settings.gates;
  const gates = new Set<string>();
  if (afterMergeMain && !contains(git, tips.spec, tips.main)) gates.add(afterMergeMain);
  if (perCommit && request.head !== tips.spec) gates.add(perCommit);
  return { ok: true, value: [...gates] };
}

export function laneCandidate(git: Git, original: string, tips: LaneTips, authorName: string): Result<string> {
  let head = original;
  for (const incoming of [tips.spec, tips.main]) {
    if (contains(git, head, incoming)) continue;
    if (contains(git, incoming, head)) {
      head = incoming;
      continue;
    }
    const merged = mergeTree(git, head, incoming);
    if (merged.kind === "failed") return { ok: false, reason: merged.reason };
    if (merged.kind === "conflict") return { ok: false, reason: "merge conflicts in " + merged.paths.join(", ") };
    const commit = git.out(["--no-replace-objects", "commit-tree", merged.tree, "-p", head, "-p", incoming,
      "-m", "Merge " + incoming + " into spec lane"]);
    if (!commit.ok) return commit;
    const author = git.out(["--no-replace-objects", "show", "-s", "--format=%an", commit.value]);
    if (!author.ok || author.value !== authorName) return { ok: false, reason: "unexpected merge author" };
    head = commit.value;
  }
  if (![original, tips.spec, tips.main].every((sha) => contains(git, head, sha))) return invalid;
  return { ok: true, value: head };
}

export function pushLaneTips(git: Git, scope: LaneScope, from: LaneTips, to: LaneTips): Result<true> & { stale?: boolean } {
  const updates = [
    { ref: heads(scope.branch), before: from.lane, after: to.lane },
    { ref: heads(scope.specBranch), before: from.spec, after: to.spec },
    { ref: heads(scope.defaultBranch), before: from.main, after: to.main },
  ].filter(({ before, after }) => before !== after);
  if (updates.some(({ before, after }) => !after || !validClaimSha(after) || (before !== null && !contains(git, after, before)))) {
    return { ok: false, reason: "refusing a non-fast-forward lane update" };
  }
  if (!updates.length) return { ok: true, value: true };
  const leases = updates.map(({ ref, before }) => "--force-with-lease=" + ref + ":" + (before ?? ""));
  const refs = updates.map(({ ref, after }) => after + ":" + ref);
  const result = git.run(["push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no",
    ...leases, "origin", ...refs], NETWORK);
  if (staleSpecLease(result, refs, heads(scope.specBranch))) return { ok: false, stale: true, reason: "spec lease rejected" };
  return !result.code && updates.every(({ ref }) => pushOutcome(result, ref).kind === "pushed")
    ? { ok: true, value: true } : { ok: false, reason: "lane publication interrupted or refused" };
}

export function followsRejection(git: Git, prior: LaneReview, next: LaneReview) {
  const { tips, candidate } = prior;
  if (next.head !== candidate || next.specBranch !== prior.specBranch || next.branch !== prior.branch
    || next.tips.lane !== tips.lane || next.tips.main !== tips.main || next.tips.spec === tips.spec
    || !contains(git, next.tips.spec, tips.spec)) return false;
  const landed = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", candidate, next.tips.spec]);
  return landed.code === 1 && !landed.stderr;
}
