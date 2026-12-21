import { claimRef } from "../claims/remote-payload";
import { fullCommit } from "../core/commit";
import { mergeTreeOutcome } from "../core/merge-tree";
import { isOffered } from "../core/people";
import { pendingBoardChange } from "../close/board";
import { checkoutPaths, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { sourceProblem, type PlanSource } from "../plan/read-plans";
import { aboutOf } from "../questions/question-doc";
import { phaseDocDone } from "../plan/state-source";
import { hasFinishedStatus } from "../graph/nodes";
import { canDispatch } from "./ordinary-capacity";
import type { WorkerReservation } from "./worker-ownership";

export function phaseProgress(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  const phase = plan?.phases.find(p => p.id === id);
  if (!phase || phase.retired) return;
  const questions = plan?.questions?.filter(q => aboutOf(q.about)?.phase === id) ?? [];
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([phase, questions]), "hex");
}

export function unpublishedPlan(plans: PlanSource, git: Git, cwd: string, spec: string) {
  const problem = sourceProblem(cwd, plans, spec);
  if (problem) return problem;
  const plan = plans.joined(spec);
  if (!plan) return;
  if (plans.record.kind !== "read" || !plans.record.live) return "current published board unavailable";
  const pending = pendingBoardChange(git, spec, plans.record.view);
  if (!pending.ok) return pending.reason;
  if (pending.value) return "unpublished board change #" + pending.value.n;
}

export function publicationProblem(plans: PlanSource, git: Git, r: Pick<WorkerReservation, "cwd" | "target">) {
  const { spec, id } = r.target;
  return unpublishedPlan(plans, git, r.cwd, spec) ?? phasePublicationProblem(plans, spec, id);
}

export function phasePublicationProblem(plans: PlanSource, spec: string, id: string) {
  const plan = plans.joined(spec);
  if (!plan) return;
  const phase = plan.phases.find(p => p.id === id);
  if (!phase || phase.retired || phase.tasks.some(t => t.unpushed)) return "phase publication unverified";
}

// Claim acquisition can publish the lane. An unpublished merge may carry
// conflict resolutions, but unrelated edits inside it must stay local.
function startupMergesOnly(git: Git, head: string) {
  const local = git.out(["--no-replace-objects", "rev-list", "--parents", head, "--not", "--remotes=origin"]);
  if (!local.ok) return false;
  for (const entry of local.value.split("\n").filter(Boolean)) {
    const [commit, left, right, extra] = entry.split(" ");
    if (!commit || !left || !right || extra || ![commit, left, right].every(fullCommit)) return false;
    const raw = git.run(["--no-replace-objects", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", left, right]);
    const replay = mergeTreeOutcome(raw);
    const tree = raw.stdout.split("\0", 1)[0];
    if (replay.kind === "failed" || raw.stderr || !tree || !fullCommit(tree)) return false;
    const changed = git.run(["--no-replace-objects", "diff", "--no-ext-diff", "--no-renames", "--ignore-submodules=none", "--name-only", "-z", tree, commit]);
    if (changed.code || changed.stderr || changed.stdout.includes("\ufffd")) return false;
    const conflicts = new Set(replay.kind === "conflict" ? replay.paths : []);
    if (changed.stdout.split("\0").some(path => path && !conflicts.has(path))) return false;
  }
  return true;
}

function publishedHistory(git: Git, r: WorkerReservation, plans: PlanSource, resumeHead?: string) {
  const { spec, id } = r.target;
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok || !r.checkout || head.value !== (resumeHead ?? r.checkout.head)) return "checkout HEAD changed";
  const branch = "refs/heads/" + r.checkout.branch;
  const remote = git.out(["ls-remote", "origin", branch], NETWORK);
  if (!remote.ok) return "remote lane changed or unavailable";
  if (remote.value && remote.value !== head.value + "\t" + branch) {
    const [tip] = remote.value.split("\t");
    if (!resumeHead || !tip || !fullCommit(tip) || remote.value !== tip + "\t" + branch
      || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", tip, resumeHead]).ok)
      return "remote lane changed or unavailable";
  }
  if (resumeHead) {
    if (!startupMergesOnly(git, resumeHead)) return "unverified startup changes in checkout";
  } else {
    const local = git.out(["rev-list", "--no-merges", "HEAD", "--not", "--remotes=origin"]);
    if (!local.ok || local.value) return "unpublished commits in checkout";
  }
  if (!r.checkout.progress || r.checkout.progress !== phaseProgress(plans, spec, id)) return "phase progress changed";
}

export function startupResumeProblem(git: Git, r: WorkerReservation, plans: PlanSource, head: string) {
  const plan = plans.joined(r.target.spec);
  const phase = plan?.phases.find(p => p.id === r.target.id);
  if (!plan || !phase || phase.retired || phase.deployed || phaseDocDone(phase)
    || !isOffered(plan.spec.owner, r.user) || plan.spec.stale || plan.spec.status === "paused" || hasFinishedStatus(plan.spec))
    return "phase is no longer open to this worker";
  const problem = recoveryProblem(git, r, plans, false) ?? publishedHistory(git, r, plans, head) ?? checkoutProblem(git, r, false);
  if (problem) return problem;
  const dirty = git.out(["--no-optional-locks", "status", "--porcelain", "--untracked-files=normal"]);
  if (!dirty.ok || dirty.value) return "startup checkout has edits or cannot be read";
  const current = git.out(["rev-parse", "HEAD"]);
  if (!current.ok || current.value !== head) return "checkout HEAD changed";
}

export function checkoutProblem(git: Git, r: WorkerReservation, refused: boolean) {
  const paths = checkoutPaths(git);
  if (paths?.top !== r.cwd || paths.common !== r.repository) return "worker checkout changed";
  const branch = git.out(["branch", "--show-current"]);
  if (!branch.ok || (r.checkout && r.checkout.branch !== branch.value)) return "worker branch changed";
  if (!refused && r.checkout && git.run(["merge-base", "--is-ancestor", r.checkout.head, "HEAD"]).code !== 0)
    return "worker checkout history changed";
}

export function recoveryProblem(git: Git, r: WorkerReservation, plans: PlanSource, refused: boolean, root = r.cwd) {
  if (!canDispatch(r.repository, r.target, r.cwd)) return "local claim still present or unreadable";
  const ref = claimRef(r.target.spec, r.target.id);
  const remote = git.out(["ls-remote", "origin", ref], NETWORK);
  if (!remote.ok || remote.value) return "remote claim still present or unreadable";
  const problem = publicationProblem(plans, git, { target: r.target, cwd: root });
  if (problem) return problem;
  if (refused) return publishedHistory(git, r, plans);
}
