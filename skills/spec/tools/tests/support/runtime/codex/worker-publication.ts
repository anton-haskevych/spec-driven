import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sameMessage } from "../../../../claims/managed-store";
import { CLAIM_REFS } from "../../../../claims/remote-payload";
import { publicationIntent, recordedHandoff } from "../../../../commands/handoff-intent";
import { fullCommit } from "../../../../core/commit";
import { gitAt, gitCommonDir, stateDirIn, type Git } from "../../../../core/git";
import { parseJson } from "../../../../core/json";
import type { Runner } from "../../../../core/run";
import { completedFooter } from "../../../../crew/crew-line";
import { joinedHandoffNote } from "../../../../plan/joined-handoff-note";
import { recordedCommit } from "../../../../plan/docs/task-evidence";
import { releaseReadback } from "../../../../runtime/codex/release-decision";
import { workerRecordChanges } from "./worker-record-changes";
import { reservationDocument } from "../../../../crew/reservations-document";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { checkoutPath } from "../../../../launch/request";
import { isLaneGroup } from "../../../../plan/docs/spec-branch-rules";
import { DEFAULT_PR_GROUP, prBranch } from "../../../../plan/docs/pr-doc";
import { phaseDocPath } from "../../../../plan/kinds";
import { phaseDocDone, readWritablePlan } from "../../../../plan/state-source";
import { isPlainObject } from "../../../../record/document";
import { RECORD_REF } from "../../../../record/layout";
import { directRecordTip, gitRecordPort } from "../../../../record/ref";
import { readRecordSnapshot } from "../../../../record/view";
import { readSessionDoc, sessionDocPath } from "../../../../sessions/session-doc";
import type { ManagedTarget } from "../../../../trees/managed-state";
import { sameSource } from "../../../../runtime/identity";
import { GENERATION } from "../../../../runtime/writer-contract";
import type { Controller } from "./crew-entry-control";
import { pending } from "./crew-worker-read";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import type { WorkerCleanup } from "./worker-cleanup";

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function quietWorker(handle: WorkerHandle) {
  const common = handle.reservation.repository;
  const path = stateDirIn(common, "crew", "reservations.json");
  if (realpathSync.native(path) !== path) return false;
  const workers = reservationDocument(readEntry(path) ?? "", common);
  const worker = workers?.[0];
  if (workers?.length !== 1 || !worker || !("handle" in worker) || !sameWorker(worker.handle, handle)
    || (worker.state !== "owned" && (!("pending" in worker) || worker.pending?.action !== "archive" || worker.state === "superseded"))) return false;

  return ["claims", "interactive", "outbox", "prune", "page", "babysit"].every(name => {
    const dir = stateDirIn(common, name);
    const entry = lstatSync(dir, { throwIfNoEntry: false });
    return !entry || (entry.isDirectory() && readdirSync(dir).length === 0);
  });
}

function releasedRegistration(git: Git, handle: WorkerHandle, branch: string, board: string, note: string) {
  const { session: own, reservation: { target, cwd, user, machine } } = handle;
  const { spec, id: phase } = target;
  const tracked = directRecordTip(git);
  const port = gitRecordPort(git);
  if (tracked?.kind !== "at" || !port) return;
  const tip = tracked.sha;
  const session = sessionDocPath(own);
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
  const change = git.out(["--no-replace-objects", "diff", "--no-renames", "--name-status", board, tip]);
  if (!parent.ok || parent.value !== board || !change.ok || change.value !== "D\t" + session) return;
  const before = readRecordSnapshot(port, board);
  if (!before.ok) return;
  const registration = before.value.doc(session);
  const doc = readSessionDoc(registration).doc;
  const joined = readWritablePlan(before.value, spec);
  const assigned = joined?.phases.find(row => row.id === phase);
  const handoff = assigned?.handoff;
  if (!assigned?.pr || prBranch(spec, assigned.pr) !== branch || assigned.tasks.some(t => t.unpushed)) return;
  if (!joined || !doc || !isPlainObject(registration) || "version" in registration || "schemaVersion" in registration
    || doc.spec !== spec || doc.mode !== "execute" || doc.tree !== basename(cwd) || doc.branch !== branch
    || doc.host !== machine || doc.who !== user || doc.planVersion !== joined.spec.planVersion
    || !isDeepStrictEqual(registration.ref, own) || handoff?.note !== note
    || !isDeepStrictEqual(handoff.actor, { ref: own, host: machine })) return;
  const specBranch = isLaneGroup(joined.spec.specBranch, assigned.pr) ? prBranch(spec, DEFAULT_PR_GROUP) : undefined;
  return { tip, group: assigned.pr, assigned, view: before.value, specBranch };
}

type Writer = string | { generation: string; joined: true };

function releaseEvidence(handle: WorkerHandle, writer: Writer, git: Git, runner: Runner) {
  const { session: own, reservation: { cwd, repository, user, machine, target } } = handle;
  const generation = typeof writer === "string" ? writer : writer.generation;
  const key = { spec: target.spec, phase: target.id, generation };
  const actor = { own, holder: { user, host: machine }, runner };
  if (typeof writer === "string") {
    const saved = recordedHandoff(cwd, key, actor);
    if (!saved) return;
    const { request, main, board } = saved.receipt.value;
    const release = stateDirIn(repository, "release-" + digest(request) + ".json");
    const receipt = readEntry(release);
    const raw = parseJson(receipt ?? "");
    if (!isPlainObject(raw) || !request.expected.local || raw.mirror !== digest(request.expected.local.record)) return;
    return { saved, request, main, board, current: () => readEntry(release) === receipt };
  }
  const saved = publicationIntent(cwd, key, actor);
  const request = saved?.request;
  const tip = directRecordTip(git);
  if (!saved || !request?.approvedHeads || tip?.kind !== "at" || process.env.GIT_ALLOW_PROTOCOL !== "file") return;
  const { board, main } = request.approvedHeads;
  const proof = { request, board, main };
  const receipt = releaseReadback(repository, proof, tip.sha, handle);
  if (!receipt) return;
  const current = () => readEntry(receipt.path) === receipt.text && releaseReadback(repository, proof, tip.sha, handle)?.text === receipt.text;
  if (current()) return { saved, request, main, board, current };
}

function joinedFooter(git: Git, release: NonNullable<ReturnType<typeof releasedRegistration>>, head: string, handle: WorkerHandle) {
  const { spec, id } = handle.reservation.target;
  const row = release.assigned;
  if (!phaseDocDone(row) || row.deployed || !joinedHandoffNote(release.view, spec, id)) return;
  const recorded = recordedCommit(row.tasks);
  if (!recorded || !fullCommit(recorded) || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", recorded, head]).ok) return;
  const result = git.out(["--no-replace-objects", "log", "-1", "--format=%B", head]);
  if (result.ok) return completedFooter(result.value);
}

function attributedProgress(git: Git, original: string, row: NonNullable<ReturnType<typeof releasedRegistration>>["assigned"],
  work: { handle: WorkerHandle; head: string; branch: string }) {
  const { handle: { reservation: { target, machine }, session }, head, branch } = work;
  const port = gitRecordPort(git);
  const initial = port && fullCommit(original) && readRecordSnapshot(port, original);
  const before = initial && initial.ok && readWritablePlan(initial.value, target.spec)?.phases.find(p => p.id === target.id);
  if (!before || before.tasks.length !== row.tasks.length) return false;
  const changed = row.tasks.filter((t, i) => !isDeepStrictEqual(t, before.tasks[i]));
  return changed.length > 0 && changed.every(task =>
    task.done && task.doneBy === session.id && isDeepStrictEqual(task.doneBySession, { ref: session, host: machine })
    && task.evidence === head + " on origin/" + branch
    && before.tasks.some(t => t.id === task.id && t.text === task.text && !t.done && !t.gate));
}

// Controller-only. The trial owner marks the bare origin with the separate
// writer generation. Neither the crew report nor the run generation supplies it.
export function workerPublication(
  controller: Controller, handle: WorkerHandle, start: ManagedTarget, writer: Writer, runner: Runner,
) {
  try {
    return inspect(controller, structuredClone(handle), structuredClone(start), writer, runner);
  } catch { return; }
}

function inspect(controller: Controller, handle: WorkerHandle, start: ManagedTarget, writer: Writer, runner: Runner) {
  const { session: own, reservation: { target, cwd, repository, user, machine } } = handle;
  const { spec, id: phase } = target;
  const { base, branch } = start;
  const generation = typeof writer === "string" ? writer : writer.generation;
  if (!GENERATION.test(generation) || target.kind !== "execute" || !sameSource(own.source, LOCAL_CODEX)
    || machine !== controller.owner.machine || user !== controller.owner.user
    || repository !== controller.common || cwd !== start.path || realpathSync.native(cwd) !== cwd
    || !checkoutPath(base.url) || base.url !== controller.originUrl || !quietWorker(handle)) return;
  const marker = join(realpathSync.native(base.url), "spec-driven-worker-trial");
  if (readEntry(marker) !== generation) return;
  const git = gitAt(cwd, runner);
  const common = gitCommonDir(git);
  if (!common.ok || common.value !== repository) return;
  const evidence = releaseEvidence(handle, writer, git, runner);
  if (!evidence) return;
  const { saved, request, main, board } = evidence;
  const { head, expected, approvedHeads, plan, note } = request;
  if (!board || !note || !expected.remote || expected.local?.claim.branch !== branch || expected.originKey !== controller.origin
    || !fullCommit(head) || head === start.head || request.defaultBranch !== base.branch || request.docs !== "main"
    || main !== base.head || plan.kind !== "joined" || plan.recordHead !== board
    || !isDeepStrictEqual(approvedHeads, { branch: typeof writer === "string" ? start.head : head, main, board })
    || !sameMessage(git, expected.remote.sha, expected.remote.document.record)) return;
  const released = releasedRegistration(git, handle, branch, board, note);
  if (!released) return;
  const { tip, group, specBranch } = released;
  if (specBranch && typeof writer === "string") return;
  const footer = typeof writer !== "string" && joinedFooter(git, released, head, handle);
  if (typeof writer !== "string" && !footer) return;

  // Existing trials retain their original phase-only contract.
  const follows = (original: string) => {
    if (footer) return attributedProgress(git, original, released.assigned, { handle, head, branch })
      && workerRecordChanges(git, handle, original, { view: released.view, tip, stage: "released" });
    if (!fullCommit(original) || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", original, board]).ok) return false;
    const diff = git.out(["--no-replace-objects", "diff", "--no-renames", "--name-status", original, tip]);
    return diff.ok && diff.value === "M\t" + phaseDocPath(spec, phase);
  };

  const current = publishedRefs(git, handle, start, { head, main, tip, specBranch, intact: () =>
    (!controller.exclusive || (controller.exclusive.generation === generation && controller.exclusive.current()))
    && readEntry(marker) === generation && readEntry(saved.file) === saved.text && evidence.current() });
  if (!current()) return;
  const handoffProof: WorkerCleanup["handoff"] = async (seen, signal) =>
    !signal.aborted && sameWorker(handle, seen) && current() ? { ok: true, value: { handle: structuredClone(handle), head } } : pending;
  return { head, tip, group, specBranch, follows, current, handoff: handoffProof, ...(footer && { footer }) };
}

function publishedRefs(git: Git, handle: WorkerHandle, { branch, base, path: cwd }: ManagedTarget,
  { head, main, tip, specBranch, intact }: { head: string; main: string; tip: string; specBranch?: string; intact(): boolean }) {
  const ref = "refs/heads/" + branch;
  const mainRef = "refs/heads/" + base.branch;
  const branches = specBranch ? [ref, "refs/heads/" + specBranch] : [ref];
  const advertised = ["ref: " + mainRef + "\tHEAD", main + "\tHEAD", ...branches.map(b => head + "\t" + b), tip + "\t" + RECORD_REF].sort();
  return () => {
    const url = git.out(["remote", "get-url", "--all", "origin"]);
    if (!url.ok || url.value !== base.url || realpathSync.native(cwd) !== cwd || !quietWorker(handle) || !intact()) return false;
    const local = git.out(["rev-parse", "--verify", "HEAD"]);
    const active = git.out(["symbolic-ref", "-q", "HEAD"]);
    if (!local.ok || local.value !== head || !active.ok || active.value !== ref) return false;
    const refs = git.run(["ls-remote", "--symref", "origin", "HEAD", ...branches, RECORD_REF, CLAIM_REFS + "/*"],
      { timeoutMs: 1500, env: { GIT_ALLOW_PROTOCOL: "file" } });
    return !refs.code && !refs.stderr && isDeepStrictEqual(refs.stdout.trimEnd().split("\n").sort(), advertised);
  };
}

export type WorkerPublication = NonNullable<ReturnType<typeof workerPublication>>;
