import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { committedDocuments } from "../../commands/managed-pickup";
import { fullCommit } from "../../core/commit";
import { gitAt, gitCommonDir, type Git } from "../../core/git";
import { NETWORK } from "../../core/remote-push";
import type { Runner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { planWriteProblem, type PlanSource } from "../../plan/read-plans";
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_FILE } from "../../playbook/settings";
import { preparePublication } from "../../publish/managed-handoff";
import { RECORD_REF } from "../../record/layout";
import type { ReviewPublication } from "./managed-review";
import type { ReviewResultScope } from "./managed-review-result";
import type { Pickup } from "./pickup-state";
import { publishedReviewPlan } from "./managed-review-plan";
import { reviewSnapshotMatches } from "./review-publication-git";
import { reviewCheckout, committedReview } from "./review-commit";

function currentPlan(p: ReviewPublication, plans: PlanSource) {
  const { spec, plan, cwd, recordHead } = p;
  const { record } = plans;
  if (plans.pending || planWriteProblem(cwd, plans, spec)) return false;
  if (record.kind === "read") {
    if (!record.live || record.view.tip.kind !== "at" || record.view.tip.sha !== recordHead) return false;
  } else if (record.kind !== "none" || recordHead !== null) return false;
  const joined = plans.joined(spec);
  return joined ? plan.kind === "joined" && plan.version === joined.spec.planVersion : plan.kind === "files";
}

function policy(git: Git, p: ReviewPublication) {
  const { main, head, spec } = p;
  const entry = git.out(["ls-tree", main, "--", SETTINGS_FILE]);
  if (!entry.ok) return;
  const raw = entry.value ? git.out(["show", main + ":" + SETTINGS_FILE]) : undefined;
  if (raw && !raw.ok) return;
  const parsed = raw && parseSettings(raw.value);
  if (parsed?.problems.length) return;
  const settings = parsed?.settings ?? DEFAULT_SETTINGS;
  const paths = settings.docs === "main" ? [SETTINGS_FILE, "docs/specs/" + spec] : [SETTINGS_FILE];
  if (main !== head && !git.out(["diff", "--quiet", main, head, "--", ...paths]).ok) return;
  return settings;
}

function project(p: ReviewPublication, plans: PlanSource, runner: Runner) {
  const { cwd, common, branch, defaultBranch, recordHead } = p;
  const git = gitAt(cwd, runner);
  const dir = gitCommonDir(git);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const origin = claimOriginKey(git);
  const local = git.out(["symbolic-ref", "-q", "HEAD"]);
  const ref = "refs/heads/" + branch;
  const main = "refs/heads/" + defaultBranch;
  if (!dir.ok || dir.value !== common || !root.ok || root.value !== cwd || realpathSync(cwd) !== cwd
    || !local.ok || local.value !== ref || !origin.ok || !origin.value || origin.value !== p.originKey
    || ![p.main, p.head].every(fullCommit) || (recordHead !== null && !fullCommit(recordHead))
    || ![main, ref].every(name => git.out(["check-ref-format", name]).ok)
    || (ref === main && p.head !== p.main) || !currentPlan(p, plans)) return;
  return { git, main, ref };
}

function exactTips(git: Git, p: ReviewPublication, tip: string, branchTip: string) {
  const { spec, recordHead } = p;
  const main = "refs/heads/" + p.defaultBranch;
  const ref = "refs/heads/" + p.branch;
  const expected = ["ref: " + main + "\tHEAD", tip + "\tHEAD", tip + "\t" + main];
  if (ref !== main) expected.push(branchTip + "\t" + ref);
  if (recordHead) expected.push(recordHead + "\t" + RECORD_REF);
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", main, ...(ref === main ? [] : [ref]),
    RECORD_REF, CLAIM_REFS + "/" + spec + "/*"], NETWORK);
  return !listed.code && !listed.stderr && isDeepStrictEqual(listed.stdout.trimEnd().split("\n").sort(), expected.sort());
}

// Assignment must not populate, prune or touch the board's base cache.
export function assignmentBase(p: ReviewPublication, pickup: Pickup, plans: PlanSource, runner: Runner) {
  const current = project(p, plans, runner);
  return !!current && reviewCheckout({ ...pickup, orientation: undefined }, runner).ok
    && exactTips(current.git, p, p.main, p.head);
}

export async function reviewBase(p: ReviewPublication, pickup: Pickup, plans: PlanSource, runner: Runner) {
  const current = project(p, plans, runner);
  return !!current && reviewCheckout({ ...pickup, orientation: undefined }, runner).ok
    && await publishedReviewPlan(current.git, p, plans) && exactTips(current.git, p, p.main, p.head);
}

function checkedArtifact(git: Git, pickup: Pickup, plans: PlanSource, runner: Runner, reviewedAt: string,
  artifact: ReviewResultScope["artifact"]) {
  const { cwd, spec } = pickup;
  const result = committedReview(pickup, runner, reviewedAt, "findings-only");
  if (!result.ok || !isDeepStrictEqual(result.value, artifact)) return;

  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  const state = plans.state(folder);
  if (!state.hasProgress || !state.phases.length || state.phases.some(row => !row.entry?.trim())) return;
  const prefix = "docs/specs/" + spec + "/";
  const paths = ["CLAUDE.md", "progress.md", ...state.phases.map(row => row.pointer), artifact.path].map(file => prefix + file);
  const checked = committedDocuments(git, cwd, reviewedAt, paths);
  if (checked?.get(prefix + artifact.path) !== artifact.text) return;
  return result.value;
}

export function checkedLocalReview(p: ReviewPublication, pickup: Pickup, plans: PlanSource, runner: Runner,
  reviewedAt: string, artifact: ReviewResultScope["artifact"]) {
  if (pickup.head !== p.head || pickup.spec !== p.spec || pickup.cwd !== p.cwd) return false;
  const current = project(p, plans, runner);
  return !!current && !!checkedArtifact(current.git, pickup, plans, runner, reviewedAt, artifact)
    && exactTips(current.git, p, p.main, p.head);
}

export function prepareReviewScope(local: Pick<ReviewResultScope, "confirmation" | "reviewedAt" | "artifact">,
  pickup: Pickup, plans: PlanSource, runner: Runner): ReviewResultScope | undefined {
  const p = local.confirmation.invitation.scope.publication;
  const { cwd, branch, defaultBranch, spec } = p;
  const git = gitAt(cwd, runner);
  const settings = policy(git, p);
  if (!settings) return;
  const { docs, board } = settings;
  const specDir = "docs/specs/" + spec + "/";
  const prepared = preparePublication(git, { defaultBranch, spec, specDir, docs, board: board.record,
    handoffFiles: [specDir + local.artifact.path] });
  if (!prepared.ok || prepared.value.main !== p.main) return;
  const publishedAt = docs === "main" ? prepared.value.publish : local.reviewedAt;
  const destination = "refs/heads/" + (docs === "main" ? defaultBranch : branch);
  if (!publishedAt) return;
  const scope = { ...local, action: "publish-review" as const, destination, publishedAt };
  if (checkedResult(scope, pickup, plans, runner, "before")) return scope;
}

export function checkedResult(scope: ReviewResultScope, pickup: Pickup, plans: PlanSource, runner: Runner, stage: "before" | "published") {
  const { reviewedAt, publishedAt, artifact, destination } = scope;
  const p = scope.confirmation.invitation.scope.publication;
  const { recordHead } = p;
  const current = project(p, plans, runner);
  if (!current || ![reviewedAt, publishedAt].every(fullCommit)) return;
  const { git, main, ref } = current;
  const result = checkedArtifact(git, pickup, plans, runner, reviewedAt, artifact);
  if (!result) return;
  const settings = policy(git, p);
  if (!settings) return;
  const onMain = settings.docs === "main";
  if (destination !== (onMain ? main : ref) || (recordHead && !settings.board.record)) return;
  if (onMain && publishedAt !== reviewedAt) {
    if (!reviewSnapshotMatches(git, p, reviewedAt, publishedAt)) return;
  } else if (publishedAt !== reviewedAt || (onMain && ref !== main)) return;

  const tip = stage === "published" && destination === main ? publishedAt : p.main;
  const branchTip = stage === "published" && destination === ref ? publishedAt : p.head;
  if (exactTips(git, p, tip, branchTip)) return result;
}
