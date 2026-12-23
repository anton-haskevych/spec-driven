import { join } from "node:path";
import { readTextIfExists } from "../../core/files";
import { findSpecs } from "../../core/spec-folders";
import { NETWORK } from "../../core/remote-push";
import { systemAsyncRunner } from "../../core/run";
import { branchHistory, type BranchHistory } from "../../crew/branch-history";
import { specBranchRefusal, type ExistingBranch } from "../../crew/spec-branch-start";
import { hasBoardBanner } from "../../plan/banner";
import { landBanner } from "../../plan/land-banner";
import { readWritablePlan } from "../../plan/state-source";
import { ghClient } from "../../pr/gh";
import { pinDefault } from "../../publish/snapshot";
import type { RecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { boardRefusal } from "../../sessions/board-writer";
import { JOIN_MAX_OPS, newSpecPlan, previewJoin } from "../join";
import { gitAt, type Git } from "../../core/git";
import { recordPortsOf } from "../../core/git-seams";
import { defaultBranch } from "../../core/run";
import { cutSpecBranch, existingSpecBranches, startPlan, type StartSeen } from "../../crew/spec-branch-start";
import { boardGraph, type BoardGraph } from "../../ready/board-graph";
import { boardBase } from "../../plan/board-base";
import { deliveryBranch } from "../../plan/docs/pr-doc";
import { validateRecordDoc } from "../../plan/kinds";
import type { PhaseDeps } from "../../plan/phase-writer";
import { writeRecord, type StoreWrite } from "../../record/write";
import { stampedBy } from "../../sessions/facts";

export type SpecBranchStarter = (projectDir: string, spec: string, shipAlone: string[]) => Promise<{ ok: boolean; lines: string[] }>;

export const systemSpecBranchStarter = (deps: PhaseDeps): SpecBranchStarter => (projectDir, spec, shipAlone) => startSpecBranch(projectDir, deps, spec, shipAlone);

// For crew start --spec: `ok: false` means the run must not start.
export async function startSpecBranch(projectDir: string, deps: PhaseDeps, spec: string, shipAlone: string[]): Promise<{ ok: boolean; lines: string[] }> {
  const refused = (reason: string) => ({ ok: false, lines: [`crew start: ${reason}`] });
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return refused("no default branch (origin/HEAD is unset)");
  const git = gitAt(projectDir, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return refused("this repo has no origin; spec-branch mode needs the board's record");
  const base = await boardBase(git, branch, "spec-branch mode");
  if (!base.ok) return refused(base.reason);
  const existing = existingSpecBranches(git, spec);
  if (!existing.ok) return refused(existing.reason);
  const current = port.fetchTip();
  if ("reason" in current) return refused(current.reason);
  const view = openRecordView(port, current);
  if (!view.ok) return refused(view.reason);
  const prior = readWritablePlan(view.value, spec);
  // Someone asked for a release, here or on another machine. Whoever starts a crew carries on with it: after its merge
  // there is no shared branch until crew continue publishes the next one.
  if (prior?.spec.release) return { ok: true, lines: [`Release of ${spec} · asked for by ${prior.spec.release.askedBy} at ${prior.spec.release.askedAt}. This run carries on with it: crew tick`] };
  const history = prior?.spec.specBranch ? undefined :
    await branchHistory(git, projectDir, systemAsyncRunner, base.value.tip, spec, existing.value);
  if (history && "reason" in history) return refused(history.reason);
  const prepared = await ensurePlan({ projectDir, git, branch, port, base: base.value }, { spec, shipAlone, existing: existing.value, history, graph: boardGraph(view.value), prior }, deps);
  if ("reason" in prepared) return refused(prepared.reason);
  let seen: StartSeen | undefined;
  const intent = { spec, cutFrom: prepared.tip, cutAt: deps.now().toISOString(), shipAlone, ...(history?.isolated && { isolated: history.isolated }) };
  const start = startPlan(intent, existing.value, (each) => (seen = each));
  const plan: typeof start = current => !history && !readWritablePlan(current, spec)?.spec.specBranch
    ? { refused: "Spec branch changed during restart." } : start(current);
  const written = await writeRecord(port, stampedBy(git, deps.env, projectDir, deps.now())(plan), { validate: validateRecordDoc });
  if ((written.kind !== "landed" && written.kind !== "unchanged") || !seen) return refused(notWritten(written));
  const cut = cutLine(git, spec, branch, seen);
  return { ok: cut.ok, lines: [...prepared.lines, cut.line] };
}

async function ensurePlan(
  project: { projectDir: string; git: Git; branch: string; port: RecordPort; base: { projectDir: string; tip: string } },
  request: { spec: string; shipAlone: string[]; existing: ExistingBranch[]; history?: BranchHistory; graph: BoardGraph; prior: ReturnType<typeof readWritablePlan> }, deps: PhaseDeps,
): Promise<{ reason: string } | { tip: string; lines: string[] }> {
  const { projectDir, git, branch, port, base } = project;
  const { spec, shipAlone, existing, history } = request;
  const folders = findSpecs(base.projectDir, spec);
  if (folders.length !== 1 || !folders[0]) return { reason: "Expected one published plan for " + spec };
  if (hasBoardBanner(readTextIfExists(join(folders[0].dir, "progress.md")) ?? "")) return { tip: base.tip, lines: [] };
  const { prior } = request;
  if (prior && prior.spec.joinedFrom !== base.tip) return { reason: "Board and file plan diverged. Preserve both copies." };
  let date = prior?.spec.joinedAt;
  if (!prior && history) {
    const preview = await previewJoin({ git, branch, spec, gh: ghClient(projectDir, deps.runner), landed: history.landed }, { ...deps, asyncRunner: systemAsyncRunner });
    if (!preview.ok) return { reason: preview.reason };
    const { planned } = preview.value;
    if (planned.spec.joinedFrom !== base.tip || planned.left.length)
      return { reason: planned.left.join("; ") || "The default branch moved during enrollment." };
    const reason = specBranchRefusal({ spec, plan: planned, existing, graph: request.graph, specBranch: { cutFrom: base.tip, shipAlone, isolated: history.isolated } });
    if (reason) return { reason };
    const write = stampedBy(git, deps.env, projectDir, deps.now())(newSpecPlan(planned, "join", () => {}));
    const result = await writeRecord(port, write, { validate: validateRecordDoc, maxOps: JOIN_MAX_OPS, boardSession: deps.boardSession });
    if (result.kind !== "landed") return { reason: result.kind === "unchanged" ? "Concurrent join. Read back the plan before starting." : notWritten(result) };
    date = planned.spec.joinedAt;
  }
  const banner = await landBanner(git, branch, spec, { day: date!.slice(0, 10), expectedProject: base.projectDir,
    beforePush: () => boardRefusal(deps) });
  if (banner.kind !== "landed") return { reason: banner.reason };
  return { tip: banner.sha, lines: ["Joined " + spec + " to the project board."] };
}

function cutLine(git: Git, spec: string, branch: string, seen: StartSeen) {
  const head = deliveryBranch(spec, seen);
  if (seen.kind === "taken-over") {
    const listed = git.run(["ls-remote", "--exit-code", "--heads", "origin", head], NETWORK);
    if (listed.code === 0) {
      const pinned = pinDefault(git, head, NETWORK);
      if (!pinned.ok || git.run(["merge-base", "--is-ancestor", seen.cutFrom, pinned.value]).code !== 0)
        return { ok: false, line: "Cannot verify the existing spec branch against its recorded base." };
      return { ok: true, line: `Spec branch: ${head} (spec-branch mode already on)` };
    }
    if (listed.code !== 2) return { ok: false, line: "Cannot verify the spec branch on origin." };
    if (seen.release) return { ok: false, line: `${head} is gone while a release is under way. Check its PR before a branch is cut again.` };
  }
  const cut = cutSpecBranch(git, spec, seen.cutFrom, seen.isolated);
  const from = `${branch} ${seen.cutFrom.slice(0, 7)}`;
  if (cut.kind !== "pushed") return { ok: false, line: `Spec branch: cannot confirm ${head} from ${from}. No worker started. Recheck before retry.` };
  return { ok: true, line: seen.kind === "taken-over" ? `Spec branch: ${head} was missing; cut again from ${from}` : `Spec branch: ${head} cut from ${from}` };
}

function notWritten(written: StoreWrite): string {
  switch (written.kind) {
    case "refused":
    case "failed":
      return written.reason;
    case "invalid":
      return written.problems.join("; ");
    case "conflict":
      return `${written.path} changed while it was written; run it again`;
    case "offline":
      return `Can't reach origin (${written.reason}); spec-branch mode is never queued, so run it again when origin answers.`;
    default:
      return "nothing written";
  }
}
