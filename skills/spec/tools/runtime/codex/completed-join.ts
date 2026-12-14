import { join, relative } from "node:path";
import { createExclusive } from "../../claims/atomic-file";
import { claimOriginKey } from "../../claims/managed-store";
import { verifyJoinRefs } from "../../commands/managed-join";
import { fullCommit } from "../../core/commit";
import { stateDirIn, type Git } from "../../core/git";
import { resolveSpec } from "../../core/spec-folders";
import { hasBoardBanner } from "../../plan/banner";
import { specDocPath } from "../../plan/kinds";
import { readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { sessionDocPath } from "../../sessions/session-doc";
import { treeWork } from "../../workspaces/changes";
import { publishedPlanRefresh, verifiedProgress, type PublishedPin } from "../claude/active-plan-refresh";
import type { activePlanWriter } from "../claude/active-plan-writer";
import { noOutstandingWrites } from "./board-end";
import type { BoardBinding } from "./board-invocation";
import { readEntry } from "./managed-entry-intent";
import type { BoardScope } from "./paired-board";
import type { PairedPlan } from "./paired-plan";
import { writerInstance } from "./writer-instance";

interface Source {
  cwd: string; common: string; branch: string; head: string; generation: string; originKey: string; spec: string; tip: string;
}

type Actor = Pick<BoardScope, "own" | "holder"> & { socket: string[] };
export type JoinedPublication = { sha: string; main: string };

function publication(source: Source, pin: PublishedPin, actor?: Actor) {
  const { cwd, common, branch, head, generation, originKey, spec, tip } = source;
  const floor = writerInstance(stateDirIn(common, "writer-floor.json"));
  const text = JSON.stringify([cwd, common, branch, head, generation, originKey, spec, tip, floor, pin, ...(actor ? [actor] : [])]);
  const file = join(common, (actor ? "spec-driven-codex-join-" : "spec-driven-completed-join-") + tip + ".json");
  return { file, digest: Bun.CryptoHasher.hash("sha256", text, "hex") };
}

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;

function endedOnly(git: Git, ref: Actor["own"], before: string, tip: string) {
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
  const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-status", "-z", before, tip, "--"]);
  return parent.ok && parent.value === before && !diff.code && !diff.stderr
    && diff.stdout === "D\0" + sessionDocPath(ref) + "\0";
}

export function rememberCompletedJoin(writer: Writer, view: RecordView, spec: string, tip: string) {
  try {
    if (view.tip.kind !== "at" || !fullCommit(tip)) return;
    const { git, generation, caller: { cwd, common, ref }, pin: { branch, head, originKey } } = writer;
    const plan = readWritablePlan(view, spec);
    if (!plan || plan.spec.joinedFrom !== head) return;
    if (!endedOnly(git, ref, view.tip.sha, tip)) return;
    const source = publishedPlanRefresh(writer, plan, view.tip.sha);
    if (!source) return;
    const proof = publication({ cwd, common, branch, head, generation, originKey, spec, tip }, source.pin);
    createExclusive(proof.file, proof.digest, crypto.randomUUID());
  } catch {
    // An unavailable cross-host source must not reverse a completed registration end.
  }
}

export function rememberCodexJoin(bound: BoardBinding, plan: JoinedPlan,
  result: JoinedPublication & { generation: string; tip: string }) {
  try {
    const { git, cwd, common, holder, input: { expectedOwn: own }, pin: { branch, head, originKey, socket } } = bound;
    const { sha, main, generation, tip } = result;
    const spec = plan.spec.name;
    if (!bound.active.matchesRequest("join " + spec) || !bound.current() || plan.spec.planVersion !== 1
      || plan.spec.joinedFrom !== head || !endedOnly(git, own, sha, tip)) return;
    const source = verifiedProgress({ git, cwd, generation, originKey, accepts(step, pin) {
      return pin.joined === sha && pin.commit === main && verifyJoinRefs(git, step.operation, main, tip).ok;
    } }, plan, tip);
    if (!source || !bound.current()) return;
    const proof = publication({ cwd, common, branch, head, generation, originKey, spec, tip }, source.pin, { own, holder, socket });
    createExclusive(proof.file, proof.digest, crypto.randomUUID());
  } catch { return; }
}

export function nativeJoinSource(bound: BoardBinding, operation: PairedPlan) {
  if (operation.action !== "plan") return;
  const { cwd, git, pin } = bound;
  const folder = resolveSpec(cwd, operation.intent.spec);
  if (typeof folder !== "string") {
    const path = relative(cwd, join(folder.dir, "progress.md"));
    const committed = git.out(["--no-replace-objects", "cat-file", "blob", pin.head + ":" + path]);
    if (committed.ok && hasBoardBanner(committed.value)) return;
  }
  return { socket: pin.socket };
}

export function completedTidyProof(bound: BoardBinding, plan: JoinedPlan, source: {
  generation: string; recordSha: string; banner: string; defaultBranch: string;
}) {
  const { git, cwd, common, holder, input: { expectedOwn: own }, pin: { head, branch, originKey, socket } } = bound;
  const { generation, recordSha: tip, banner: commit, defaultBranch } = source;
  const { name: spec, joinedFrom } = plan.spec;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string" || !bound.current() || joinedFrom !== head) return false;
  const path = relative(cwd, join(folder.dir, "progress.md"));
  const created = git.out(["--no-replace-objects", "--literal-pathspecs", "log", "-1", "--format=%H", "--diff-filter=A",
    tip, "--", specDocPath(spec)]);
  if (!created.ok || !fullCommit(created.value)) return false;
  const proof = publication({ cwd, common, branch, head, generation, originKey, spec, tip },
    { path, defaultBranch, commit, joined: created.value }, { own, holder, socket });
  return readEntry(proof.file) === proof.digest;
}

export function completedJoinProgress(git: Git, scope: Pick<BoardScope, "cwd" | "common" | "own" | "runtime" | "holder">,
  operation: PairedPlan, source: true | { socket: string[] }) {
  if (scope.runtime !== "codex" || operation.action !== "plan"
    || (source === true && (operation.command !== "task" || operation.intent.action !== "edit"))) return;
  const { generation, expectedTip: tip, intent: { spec } } = operation;
  const { cwd, common, own } = scope;
  const origin = claimOriginKey(git);
  const port = gitRecordPort(git);
  if (!port || !origin.ok || !origin.value || !fullCommit(tip)) return;
  const opened = openRecordView(port, { kind: "at", sha: tip });
  if (!opened.ok || opened.value.version(sessionDocPath(own))) return;
  const plan = readWritablePlan(opened.value, spec);
  if (!plan) return;
  const head = plan.spec.joinedFrom;
  const originKey = origin.value;
  return verifiedProgress({ cwd, git, generation, originKey, accepts(_step, pin) {
    const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
    const current = git.out(["rev-parse", "--verify", "HEAD"]);
    const work = treeWork(git);
    if (!branch.ok || !current.ok || current.value !== head || !work.ok || work.value.ahead !== 0 || work.value.edited !== 0
      || !noOutstandingWrites({ git, common, input: { expectedOwn: own } }).ok) return false;
    const actor = source === true ? undefined : { own, holder: scope.holder, socket: source.socket };
    const proof = publication({ cwd, common, branch: branch.value, head, generation, originKey, spec, tip }, pin, actor);
    return readEntry(proof.file) === proof.digest;
  } }, plan, tip) || undefined;
}
