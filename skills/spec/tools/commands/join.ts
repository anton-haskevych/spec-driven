import { hasBoardBanner } from "../plan/banner";
import { JOIN_MAX_OPS, newSpecPlan } from "../plan/new-spec";
import { hubPlans, planWriteProblem, originPlans } from "../plan/read-plans";
import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import type { Result } from "../core/result";
import { isoTimestamp } from "../core/schedule";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { boardWriter } from "../sessions/facts";
import { stampedBy } from "../sessions/facts";
import { isGoodToShow } from "../record/read";
import type { RecordPort } from "../record/ref";
import type { Seamed } from "../core/git-seams";
import { recordPortsOf } from "../sync/write-ports";
import { writeRecord, type StoreWrite } from "../record/write";
import { boardBase, boardBaseHere, type BoardBase } from "../plan/board-base";
import { planJoin, type JoinPlan } from "../plan/join";
import { copyFromFiles } from "../plan/upgrade-read";
import { ghClient, type GhClient } from "../pr/gh";
import { readTreeCopies } from "../plan/join-copies";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { landBanner } from "../plan/land-banner";
import { joinFromTree } from "./join-from-tree";
import { joinTidy } from "./join-tidy";

export const JOIN_USAGE = "join <spec> [--from-tree | --tidy]";
const FROM_TREE = "--from-tree";
const TIDY = "--tidy";

export interface JoinDeps extends Seamed {
  runner: Runner;
  asyncRunner: AsyncRunner;
  now: () => Date;
  env?: Env;
}

interface Joining {
  git: Git;
  branch: string;
  port: RecordPort;
  spec: string;
  gh: GhClient;
}

export function systemJoinDeps(): JoinDeps {
  return { runner: systemRunner, asyncRunner: systemAsyncRunner, now: () => new Date(), env: process.env };
}

export async function joinCommand(projectDir: string, args: readonly string[], deps: JoinDeps = systemJoinDeps()): Promise<string> {
  const { problem } = boardWriter(deps);
  if (problem) return `join: refused, nothing written. ${problem}`;
  const [spec, ...extra] = args;
  if (spec !== undefined && extra.length === 1 && extra[0] === FROM_TREE) return joinFromTree(projectDir, spec, deps);
  if (spec !== undefined && extra.length === 1 && extra[0] === TIDY) return joinTidy(projectDir, spec, deps);
  if (spec === undefined || extra.length > 0) return `usage: ${JOIN_USAGE}`;
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return `join: ${NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written")}`;
  const git = gitAt(projectDir, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return "join: this repo has no origin; the board's record lives there";
  if (isJoinedHere(git, branch, spec, deps)) return alreadyJoined(spec);
  const joining = { git, branch, port, spec, gh: ghClient(projectDir, deps.runner) };
  const base = boardBase(git, branch, "a join");
  if (!base.ok) return "join: refused, nothing written. " + base.reason;
  const folders = base.value.docs.named(spec);
  if (folders.length === 1 && hasBoardBanner(folders[0]!.read("progress.md") ?? "")) {
    const read = originPlans(git, deps, deps.now());
    const plans = read.published ?? read;
    const problem = planWriteProblem(base.value.docs, plans, spec);
    if (problem) return "join: refused, nothing written. " + problem;
    return plans.record.kind === "read" && plans.record.live ? alreadyJoined(spec) : "join: cannot confirm the board";
  }
  const preview = await previewJoin(joining, deps, base.value);
  if (!preview.ok) return `join: refused, nothing written. ${preview.reason}`;
  const { planned, treesRead } = preview.value;
  if (planned.left.length) return "join: refused, nothing written. " + planned.left.join("; ");
  const stamp = stampedBy(git, deps.env, projectDir, deps.now());
  const written = await writeRecord(port, stamp(newSpecPlan(planned, "join")), {
    validate: validateRecordDoc, maxOps: JOIN_MAX_OPS,
  });
  const lines = (written.kind === "landed" ? planned.recorded : []).map((line) => `join: ${line}`);
  return [...lines, await resultLine(joining, planned, written, treesRead)].join("\n");
}

const alreadyJoined = (spec: string) => "join: " + spec + " is already on the board";

// Every start asks this first, so it waits for nobody. Only a plan on the board with its banner on main settles it. Whatever
// else this computer has can be behind, or a banner that still has to land.
function isJoinedHere(git: Git, branch: string, spec: string, deps: JoinDeps): boolean {
  const read = hubPlans(git, deps, deps.now()), plans = read.published ?? read;
  if (!isGoodToShow(plans.record) || !plans.isJoined(spec)) return false;
  const base = boardBaseHere(git, branch, [spec]);
  if (!base.ok || planWriteProblem(base.value.docs, plans, spec)) return false;
  const [folder, ...others] = base.value.docs.named(spec);
  return !!folder && !others.length && hasBoardBanner(folder.read("progress.md") ?? "");
}

export async function previewJoin(joining: Pick<Joining, "git" | "branch" | "spec" | "gh"> & { landed?: (head: string) => boolean },
  deps: Pick<JoinDeps, "asyncRunner" | "now">, base: BoardBase): Promise<Result<{ planned: JoinPlan; treesRead: number }>> {
  const { git, branch, spec } = joining;
  const { tip, docs } = base;
  const folders = docs.named(spec);
  const [folder] = folders;
  if (!folder) return { ok: false, reason: `No spec named ${spec} on origin/${branch}; land the spec first.` };
  if (folders.length > 1) return { ok: false, reason: `${folders.length} specs are named ${spec} on origin/${branch}.` };
  const state = loadSpecStateFromFiles(folder);
  if (!state.hasProgress) return { ok: false, reason: `${spec} is still in prep; it has no phases to put on the board.` };
  const trees = await readTreeCopies(git, deps.asyncRunner, tip, { spec, published: docs.prefix + folder.path }, joining.landed);
  if (!trees.ok) return trees;
  const { gh } = joining;
  const planned = planJoin({
    spec, joinedAt: isoTimestamp(deps.now()), base: { tree: branch, head: tip, state }, trees: trees.value,
    onBase: folder.has,
    copy: (phases) => copyFromFiles(folder.read, spec, phases, gh),
  });
  return "refused" in planned ? { ok: false, reason: planned.refused } : { ok: true, value: { planned, treesRead: trees.value.length } };
}

async function resultLine(joining: Joining, planned: JoinPlan, written: StoreWrite, treesRead: number): Promise<string> {
  const { spec } = joining;
  if (written.kind === "landed") {
    const tasks = planned.phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
    const counts = `${planned.phases.length} phases, ${tasks} tasks, ${treesRead} ${treesRead === 1 ? "worktree" : "worktrees"} read`;
    return `join: ${spec} is on the board (${counts})${await bannerPart(joining)}`;
  }
  if (written.kind === "unchanged" || (written.kind === "conflict" && written.path === specDocPath(spec))) {
    return alreadyJoined(spec) + await bannerPart(joining);
  }
  if (written.kind === "offline") return `join: refused, nothing written. Can't reach origin (${written.reason}); a join is never queued.`;
  if (written.kind === "invalid") return `join: refused, nothing written. ${written.problems.join("; ")}`;
  if (written.kind === "conflict") return `join: refused, nothing written. ${written.path} is already on the record.`;
  return `join: refused, nothing written. ${written.reason}`;
}

async function bannerPart(joining: Joining): Promise<string> {
  const landed = await landBanner(joining.git, joining.branch, joining.spec, joining.port);
  if (landed.kind === "landed") return ` · banner landed on ${joining.branch} (${landed.sha.slice(0, 7)})`;
  if (landed.kind === "unchanged") return "";
  return ` · banner not on ${joining.branch} yet (${landed.reason}); run join again to land it`;
}
