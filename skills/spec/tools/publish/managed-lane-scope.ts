import { workerRoster, type HelperReader } from "../workspaces/worker-roster";
import { existsSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { previewClaim, type ManagedClaimDeps, type Reservation } from "../claims/managed";
import { matchingMirror } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { isPrGroup, prClaimGroup } from "../claims/pr-claim";
import { validClaimSha } from "../claims/remote-documents";
import type { CloseScope } from "../close/gather";
import { readClosePlan } from "../close/plan";
import type { Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import type { Result } from "../core/result";
import { isSpecDocPath, resolveSpec } from "../core/spec-folders";
import { specBranchProblems } from "../plan/docs/spec-branch-rules";
import { laneOf, specLayout } from "../pr/groups";
import { NOTES_LAYOUT, RECORD_TRACKING_REF } from "../record/layout";
import { sameSession } from "../runtime/identity";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { uncommittedPaths } from "../workspaces/changes";
import type { LaneRef } from "./merge-back";

export interface LaneRequest {
  spec: string;
  phase: string;
  group: string;
  head: string;
  expected: Reservation;
  recordHead: string;
  mergeDate?: string;
  defaultBranch: string;
  docs: "branch" | "main";
}

export interface LaneScope extends LaneRef {
  cutFrom: string;
  phases: string[];
  specDir: string;
  handoffFiles: string[];
  readBoard: CloseScope["readBoard"];
}

export function laneScope(git: Git, projectDir: string, request: LaneRequest, now: Date): Result<LaneScope> {
  const { spec, phase, group, defaultBranch, recordHead } = request;
  const branch = request.expected.local?.claim.branch;
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const specDir = relative(projectDir, folder.dir) + "/";
  if (!isSpecDocPath(specDir) || folder.dir !== realpathSync(folder.dir)) return { ok: false, reason: "unsafe spec directory" };
  const plan = readClosePlan(git, { projectDir, spec, now, fetch: true });
  if (!plan.ok) return plan;
  const { plans, readBoard } = plan.value;
  const joined = plans.joined(spec);
  const tracking = git.out(["rev-parse", "--verify", RECORD_TRACKING_REF]);
  if (!tracking.ok || tracking.value !== recordHead || !validClaimSha(recordHead) || !joined?.spec.specBranch ||
    specBranchProblems(joined.spec, joined.phases).length) {
    return { ok: false, reason: "a current, complete spec branch plan is required" };
  }
  const { cutFrom } = joined.spec.specBranch;
  if (joined.phases.some(({ file }) => {
    const path = join(folder.dir, file);
    return relative(folder.dir, path) !== file || !path.startsWith(folder.dir + sep) || (existsSync(path) && realpathSync(path) !== path);
  })) return { ok: false, reason: "unverified phase paths in spec lane" };
  const layout = specLayout(plans.state(folder), joined.spec.specBranch);
  const specBranch = layout.finalPr?.head;
  const lane = layout.groups.get(group);
  const target = lane?.phases.find((row) => row.id === phase);
  if (!isPrGroup(group) || !branch || !specBranch || !validClaimSha(cutFrom) || !target?.entry ||
    !lane || laneOf(layout, branch) !== group || [...layout.groups.values()].filter((g) => g.branch === branch).length !== 1 ||
    new Set([branch, specBranch, defaultBranch]).size !== 3 || !git.out(["check-ref-format", "refs/heads/" + defaultBranch]).ok) {
    return { ok: false, reason: "the claimed phase must belong to exactly this spec lane" };
  }
  const files = ["CLAUDE.md", "progress.md", target.pointer].map((file) => specDir + file);
  if (!git.out(["--literal-pathspecs", "ls-files", "--error-unmatch", "--", ...files]).ok) {
    return { ok: false, reason: "untracked spec or phase" };
  }
  const handoffFiles = [specDir + target.pointer];
  if (joined.spec.layout < NOTES_LAYOUT) handoffFiles.push(specDir + phaseInFlightFile(phase));
  const phases = lane.phases.map((p) => p.id);
  return { ok: true, value: { spec, branch, specBranch, defaultBranch, phases, specDir, cutFrom, handoffFiles, readBoard } };
}

export function cleanLane(git: Git, request: LaneRequest): Result<true> {
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const ref = git.out(["symbolic-ref", "-q", "HEAD"]);
  const paths = uncommittedPaths(git);
  const key = claimOriginKey(git);
  const merge = git.run(["rev-parse", "--verify", "-q", "MERGE_HEAD"]);
  if (!head.ok || !validClaimSha(head.value) || head.value !== request.head || !ref.ok ||
    ref.value !== "refs/heads/" + request.expected.local?.claim.branch || !paths.ok || paths.value.length ||
    !verifiedIndexForRemoval(git) || merge.code !== 1 || !key.ok || !key.value || key.value !== request.expected.originKey) {
    return { ok: false, reason: "lane requires the clean claimed checkout, exact commit and original destination" };
  }
  return { ok: true, value: true };
}

export type LaneClaims = ManagedClaimDeps & { helpers?: HelperReader };

export async function verifyLaneOwner(
  dir: string, request: LaneRequest, scope: LaneScope, claims: LaneClaims,
): Promise<Result<true>> {
  const { spec, phase, group, expected, head } = request;
  const preview = await previewClaim(dir, { spec, phase, action: "release" }, {
    ...claims,
    get own() { return claims.own; },
    get holder() { return claims.holder; },
    async read() {
      const read = await claims.read();
      if (!read.ok) return read;
      const { documents, remoteDocuments, snapshot, worktrees } = read.value;
      const rivals = [...documents, ...(remoteDocuments ?? []).map((d) => d.document)].some(({ claim }) => {
        if (claim.spec === spec && claim.phase === phase) return false;
        return claim.branch === scope.branch || (claim.spec === spec && (scope.phases.includes(claim.phase) ||
          prClaimGroup(claim.phase)?.toLowerCase() === group.toLowerCase()));
      });
      const helpers = claims.helpers && await claims.helpers();
      const occupied = claims.helpers
        ? !helpers?.length || !workerRoster(dir, claims.own, snapshot, helpers)
        : snapshot.sessions.some(s => {
            if (sameSession(s.ref, claims.own)) return false;
            const cwd = realpathSync(s.cwd);
            return cwd === dir || cwd.startsWith(dir + sep);
          });
      const trees = worktrees.filter((tree) => tree.branch === scope.branch);
      if (occupied || rivals || trees.length !== 1 || trees[0]?.path !== dir || trees[0].head !== head ||
        trees[0].detached || trees[0].prunable) {
        return { ok: false, reason: "another claimant, occupant or workspace change prevents merge-back" };
      }
      return read;
    },
  });
  if (!preview.ok) return preview;
  const { local, remote } = preview.value;
  if (!local || !remote || !isDeepStrictEqual(preview.value, expected) || !matchingMirror(local, remote, claims.holder) ||
    !sameSession(local.claim.ref, claims.own) || local.claim.workspace !== dir) {
    return { ok: false, reason: "merge-back needs the exact current local and origin reservation" };
  }
  return { ok: true, value: true };
}
