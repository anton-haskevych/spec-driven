import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { matchingMirror } from "../../claims/managed-owner";
import type { HandoffRequest } from "../../commands/managed-handoff";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { isGateItem } from "../../core/gate";
import type { Git } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { isSpecDocPath, resolveSpec } from "../../core/spec-folders";
import { terminalWord } from "../../launch/request";
import type { Handoff } from "../../plan/docs/phase-doc";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { SETTINGS_FILE } from "../../playbook/settings";
import { cleanHandoff, handoffScope, publishedFeature } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { NOTES_LAYOUT } from "../../record/layout";
import { recordViewOf } from "../../record/read";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { sessionDocPath } from "../../sessions/session-doc";
import { uncommittedPaths } from "../../workspaces/changes";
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
  published?: string;
  progress?: ProgressHistory;
}

export function publishedJoinedCode(git: Git, target: PickupTarget, head: string) {
  return !!fileCommits(git, target.head, head)?.length && exactPublishedHead(git, target, head);
}

function exactPublishedHead(git: Git, target: PickupTarget, head: string) {
  if (target.docs !== "main" || target.branch === target.defaultBranch) return false;
  const clean = uncommittedPaths(git);
  if (!clean.ok || clean.value.length) return false;
  return publishedFeature(git, target.branch, head);
}

export function joinedHistory(git: Git, target: PickupTarget, head: string, view: RecordView, { own, holder }: Pick<EditDeps, "own" | "holder">,
  registration: EntryReceipt["registration"]): Pick<FileHistory, "commits" | "published"> | undefined {
  const commits = fileCommits(git, target.head, head);
  if (!commits || registration.kind !== "registered") return;
  const phase = (snapshot: RecordView) => readWritablePlan(snapshot, target.spec)?.phases.find(row => row.id === target.phase);
  const row = phase(view);
  if (!row) return;
  const actor = { ref: own, host: holder.host };
  const changed = row.tasks.flatMap(item => {
    if (!row.code || !item.done || item.gate || isGateItem(item.text) || item.doneBy !== own.id
      || !isDeepStrictEqual(item.doneBySession, actor) || !item.evidence) return [];
    const [sha] = item.evidence.split(" ", 1);
    if (!sha || !fullCommit(sha) || sha === target.head) return [];
    const code = sha + " on origin/" + target.branch;
    return item.evidence === code || item.evidence.startsWith(code + " · ") ? [{ item, sha }] : [];
  });
  if (!changed.length) return { commits };
  const port = gitRecordPort(git);
  const pickup = port && openRecordView(port, { kind: "at", sha: registration.sha });
  const original = pickup?.ok && phase(pickup.value);
  if (!original || !original.code || !commits.length) return;
  const positions = new Map(commits.map((commit, index) => [commit.sha, index]));
  let latest = -1;
  for (const { item, sha } of changed) {
    const index = positions.get(sha);
    if (index === undefined || !original.tasks.some(t => t.id === item.id && !t.done && t.text === item.text)) return;
    latest = Math.max(latest, index);
  }
  const published = commits[latest]?.sha;
  if (!published || !exactPublishedHead(git, target, published)) return;
  return { commits: commits.slice(latest + 1), published };
}

export function originalJoinedPhase(git: Git, cwd: string, target: PickupTarget, { own, holder }: Pick<EditDeps, "own" | "holder">,
  registration: EntryReceipt["registration"], board: string, view: RecordView, handoff: Handoff, note: string) {
  if (handoff.note !== note || handoff.by !== own.id || !isDeepStrictEqual(handoff.actor, { ref: own, host: holder.host })) return;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", board]);
  const port = gitRecordPort(git);
  if (!port || !parent.ok || !fullCommit(parent.value)) return;
  const prior = openRecordView(port, { kind: "at", sha: parent.value });
  if (!prior.ok || !editRegistration(git, cwd, target, own, holder, registration, prior.value)) return;
  const path = phaseDocPath(target.spec, target.phase);
  const previous = prior.value.doc(path);
  const phaseVersion = prior.value.version(path);
  if (!phaseVersion || !isRecord(previous) || !isRecord(previous.handoff) || previous.handoff.note === note
    || !isDeepStrictEqual(view.doc(path), { ...previous, handoff })) return;
  const changed = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", parent.value, board, "--"]);
  const allowed = [path, sessionDocPath(own)];
  if (changed.code || changed.stderr || changed.stdout.split("\0").some(name => name && !allowed.includes(name))) return;
  return { parent: parent.value, phaseVersion };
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
  if (approved && (approved.main !== main || !Array.isArray(approved.commits))) return false;
  if (plan.kind === "files") {
    if (approved && !isDeepStrictEqual(approved.commits, fileCommits(git, target.head, head, path, approved.progress))) return false;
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
    if (approved) {
      const history = joinedHistory(git, target, request.head, view, deps, proof.registration);
      if (!history || history.published !== approved.published || !isDeepStrictEqual(history.commits, approved.commits)
        || approved.progress || request.approvedHeads?.branch !== (history.published ?? target.head)) return false;
    }
  } else if (joined || approved?.published !== undefined) return false;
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
  return board.ok && !board.value && editRefs(git, inputs, target, approved?.published ?? target.head)
    && editCheckout(git, cwd, target, request.head, inputs, holder);
}
