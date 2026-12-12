import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { matchingMirror } from "../../claims/managed-owner";
import type { HandoffRequest } from "../../commands/managed-handoff";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { isSpecDocPath, resolveSpec } from "../../core/spec-folders";
import { terminalWord } from "../../launch/request";
import { SETTINGS_FILE } from "../../playbook/settings";
import { cleanHandoff, handoffScope } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { NOTES_LAYOUT } from "../../record/layout";
import { recordViewOf } from "../../record/read";
import { sessionDocPath } from "../../sessions/session-doc";
import { sameSession } from "../identity";
import type { EditDeps } from "../managed-edit";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { writerSessionRefusal } from "../writer-state";
import type { editProof, EntryReceipt } from "./entry-success";
import { fileProgress, progressRevision, type ProgressHistory } from "./file-progress";
import { entryFile } from "./managed-entry-intent";

export interface FileHistory {
  main: string;
  board: string | null;
  commits: { sha: string; files: string[] }[];
  progress?: ProgressHistory;
}

export function fileCommits(git: Git, base: string, head: string, note?: string, progress?: ProgressHistory): FileHistory["commits"] | undefined {
  if (!fullCommit(base) || !fullCommit(head)) return;
  if (progress && (!note || !progress.revisions.length)) return;
  if (base === head && note === undefined) return [];
  const list = git.out(["--no-replace-objects", "rev-list", "--reverse", "--max-count=101", base + ".." + head, "--"]);
  if (!list.ok) return;
  const ids = list.value.split("\n");
  if (ids.length > 100 || ids.at(-1) !== head) return;
  const commits: FileHistory["commits"] = [];
  let revision = -1;
  let parent = base;
  for (const sha of ids) {
    if (!fullCommit(sha)) return;
    const raw = git.run(["--no-replace-objects", "cat-file", "commit", sha]);
    const parents = raw.stdout.split("\n\n", 1)[0]?.split("\n").filter(line => line.startsWith("parent "));
    if (raw.code || raw.stderr || !isDeepStrictEqual(parents, ["parent " + parent])) return;
    const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", parent, sha, "--"]);
    const files = diff.stdout.split("\0");
    if (diff.code || diff.stderr || files.pop() !== "" || !files.length || files.some(path =>
      !terminalWord(path) || path.includes("\uFFFD") || path === SETTINGS_FILE)) return;
    if (note !== undefined && sha === head) {
      if (!isDeepStrictEqual(files, [note])) return;
    } else if (files.some(isSpecDocPath)) {
      if (!progress || !files.includes(progress.phase) || !files.every(file => file === progress.phase || file === progress.overview)) return;
      const next = progressRevision(git, sha, progress);
      if (next <= revision) return;
      revision = next;
    }
    commits.push({ sha, files });
    parent = sha;
  }
  return !progress || revision === progress.revisions.length - 1 ? commits : undefined;
}

function noteOnlyHistory(git: Git, target: PickupTarget, request: HandoffRequest, dir: string, main: string,
  approved?: FileHistory): boolean {
  const { head, plan, docs } = request;
  const path = dir + phaseInFlightFile(target.phase);
  if (approved && (approved.main !== main || !Array.isArray(approved.commits)
    || !isDeepStrictEqual(approved.commits, fileCommits(git, target.head, head, plan.kind === "files" ? path : undefined, approved.progress)))) return false;
  if (plan.kind === "files") {
    const parent = approved?.commits.at(-2)?.sha ?? target.head;
    const parents = git.out(["--no-replace-objects", "show", "-s", "--format=%P", head]);
    if (!parents.ok || parents.value !== parent) return false;
    const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", parent, head]);
    const file = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", head, "--", path]);
    if (diff.code || diff.stdout !== path + "\0" || !file.ok || !file.value.startsWith("100644 blob ")) return false;
  } else if (!approved && head !== target.head) return false;
  if (docs === "branch") return true;
  const pending = pendingSpecDocs(git, main);
  return pending.ok && !pending.value.deleted.length &&
    pending.value.publish.every(file => plan.kind === "files"
      && (file === path || file === approved?.progress?.phase || file === approved?.progress?.overview));
}

export function currentScope(
  git: Git, cwd: string, target: PickupTarget, proof: NonNullable<ReturnType<typeof editProof>>, request: HandoffRequest,
  inputs: RuntimeBoardInputs, deps: EditDeps, approved?: FileHistory, receipt?: EntryReceipt,
): boolean {
  const { own, holder, installations } = deps;
  const { spec, phase, branch } = target;
  const { local, remote } = request.expected;
  const { snapshot, plans, worktrees, base } = inputs;
  const caller = snapshot.sessions.find((row) => sameSession(row.ref, own));
  const sources = installations.map(({ source }) => source);
  if (caller?.status !== "busy" || caller.attention || caller.parent || caller.continuation
    || writerSessionRefusal(git, { projectDir: cwd, own, sources, snapshot, rollback: false })) return false;
  const trees = worktrees.filter((tree) => tree.path === cwd || tree.branch === branch);
  const tree = trees[0];
  if (!local || !remote || !matchingMirror(local, remote, holder) || !sameSession(local.claim.ref, own)
    || local.claim.workspace !== cwd || local.claim.branch !== branch || trees.length !== 1 || !tree || tree.detached
    || tree.prunable || tree.locked || tree.branch !== branch || tree.path !== cwd || tree.head !== request.head
    || base.branch !== target.defaultBranch || plans.pending || !cleanHandoff(git, request).ok) return false;
  const view = recordViewOf(plans.record);
  if (approved && (view?.tip.kind === "at" ? view.tip.sha : null) !== approved.board) return false;
  if ((plans.record.kind === "read" && !plans.record.live)
    || !editRegistration(git, cwd, target, own, holder, proof.registration, view)
    || (proof.registration.kind === "skipped" && view?.version(sessionDocPath(own)) !== undefined)) return false;
  const joined = plans.joined(spec);
  if (request.plan.kind === "joined") {
    const handoff = joined?.phases.find((row) => row.id === phase)?.handoff;
    if (!joined || joined.spec.layout < NOTES_LAYOUT || view?.tip.kind !== "at" || view.tip.sha !== request.plan.recordHead
      || !isDeepStrictEqual(handoff?.actor, { ref: own, host: holder.host })) return false;
  } else if (joined) return false;
  const scope = handoffScope(git, cwd, request, new Date(deps.now()));
  if (!scope.ok || !noteOnlyHistory(git, target, request, scope.value.specDir, base.sha, approved)) return false;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return false;
  const row = plans.state(folder).phases.find((row) => row.id === phase);
  if (!row?.entry || !request.note) return false;
  let original = row.entry;
  if (approved?.progress) {
    const file = entryFile(git, own, target);
    if (!file.ok || !receipt || joined) return false;
    const progress = fileProgress(git, cwd, target, file.value, receipt);
    if (!progress || !isDeepStrictEqual(progress.history, approved.progress) || progress.pointer !== row.pointer) return false;
    original = progress.original;
  }
  if (proof.matchesPickup(row.pointer, original, request.note)) return false;
  if (!joined) {
    const previous = !target.fresh && git.run(["--no-replace-objects", "show", target.head + ":"
      + scope.value.specDir + phaseInFlightFile(phase)]);
    if ((previous && previous.code) || !proof.matchesPickup(row.pointer, original, previous ? previous.stdout : undefined)) return false;
  }
  const board = scope.value.readBoard();
  return board.ok && !board.value && editRefs(git, inputs, target, target.head)
    && editCheckout(git, cwd, target, request.head, inputs, holder);
}
