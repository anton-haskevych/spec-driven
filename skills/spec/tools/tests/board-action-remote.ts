import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../claims/managed-store";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { planAuthorLine } from "../context/plan-author";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { readPlansAt } from "../plan/read-plans";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { runBoardAction, type TaskEditScope } from "../runtime/codex/board-action";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";

const worker = { source: codexSource, id: "worker-1" };
const overseer = { source: codexSource, id: "overseer-1" };
const workerPath = sessionDocPath(worker);
const peerPath = sessionDocPath(overseer);
const specPath = specDocPath("alpha");
const phasePath = phaseDocPath("alpha", "1");
const actor = { ref: worker, host: hostname() };
const now = () => new Date("2026-12-12T12:00:00Z");
const text = "Review the change";
const edit = ["update", "alpha", "edit", "1.1", text, "--from", "1"];
const approved = { ok: true, value: true } as const;

function participants(repo: TestRepo, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const origin = claimOriginKey(gitAt(cwd, runner));
  assert(origin.ok && origin.value);
  const generation = crypto.randomUUID();
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
  const installations = [
    { source: claudeSource, candidate: { ...candidate, root: join(repo.root, "other-package") } },
    { source: codexSource, candidate },
  ];
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
    schemaVersion: 1, generation, installations, originKey: origin.value,
  }));
  const snapshot: SessionSnapshot = {
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
    sessions: [worker, overseer].map(ref => runtimeSession(ref, { cwd, status: "busy" })),
  };
  function caller(own: SessionRef): ManagedBoardDeps {
    return {
      own, runner, installations, now, env: { CODEX_THREAD_ID: own.id },
      inspectCandidate: path => ({ ok: true, value: { ...candidate, root: path } }),
      refreshSessions: async () => ({ ok: true, value: snapshot }),
    };
  }
  const author = caller(worker);
  const peer = caller(overseer);
  const register = (mode: "execute" | "overseer") =>
    managedBoard(cwd, { action: "register", spec: "alpha", generation, mode }, mode === "execute" ? author : peer);
  return { cwd, generation, author, peer, register };
}

function board(repo: TestRepo) {
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const blob = (path: string) => origin("rev-parse", RECORD_REF + ":" + path);
  const doc = (path: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  function changed(parent: string, ...paths: string[]) {
    assert.equal(origin("rev-parse", RECORD_REF + "^"), parent);
    assert.deepEqual(origin("diff", "--name-only", parent, RECORD_REF).split("\n").sort(), paths.sort());
  }
  return { origin, tip, blob, doc, changed };
}

type Participants = ReturnType<typeof participants>;
type Board = ReturnType<typeof board>;

async function registrationRace(pair: Participants, record: Board, initial: string) {
  const { author, register, cwd, generation } = pair;
  const first = await register("execute");
  assert(first.ok && first.value.kind === "registered", JSON.stringify(first));
  record.changed(initial, workerPath);
  assert.equal(first.value.sha, record.tip());
  const target = { cwd, generation, expectedTip: first.value.sha };
  let peerTip: string | undefined;
  const raced = await runBoardAction(edit, target, async () => {
    const second = await register("overseer");
    if (second.ok && second.value.kind === "registered") peerTip = second.value.sha;
    return approved;
  }, author);
  assert(!raced.ok && raced.reason.includes("board changed"), JSON.stringify(raced));
  assert.equal(record.tip(), peerTip);
  record.changed(first.value.sha, peerPath);
  assert.partialDeepStrictEqual(record.doc(peerPath), { ref: overseer, mode: "overseer", planVersion: 1 });
  assert.partialDeepStrictEqual(record.doc(workerPath), { ...actor, mode: "execute", planVersion: 1 });
  assert.partialDeepStrictEqual(record.doc(specPath), { planVersion: 1 });
}

async function refusedApprovals(pair: Participants, record: Board) {
  const { cwd, generation, author, peer } = pair;
  const target = { cwd, generation, expectedTip: record.tip() };
  const caller = { ...author };
  let reviewed = 0;
  const changed = await runBoardAction(edit, target, async scope => {
    reviewed++;
    scope.operation.intent.text = "Unreviewed";
    return approved;
  }, caller);
  assert(!changed.ok && changed.reason.includes("Confirm"));
  const swapped = await runBoardAction(edit, target, async () => {
    reviewed++;
    caller.own = peer.own;
    caller.env = peer.env;
    return approved;
  }, caller);
  assert(!swapped.ok && swapped.reason.includes("Confirm"));
  assert.equal(reviewed, 2);
  assert.equal(record.tip(), target.expectedTip);
}

async function approvedEdit(pair: Participants, record: Board) {
  const { cwd, generation, author } = pair;
  const expectedTip = record.tip();
  const reviewed: TaskEditScope = {
    actor, cwd, who: "spec-tests", previousText: "Do the thing", planVersion: 1,
    operation: { action: "plan", command: "task", expectedTip, generation,
      intent: { spec: "alpha", phase: "1", task: "1.1", action: "edit", text } },
  };
  let reviews = 0;
  const approve = async (scope: TaskEditScope) => {
    reviews++;
    return isDeepStrictEqual(scope, reviewed) ? approved : { ok: false, reason: "Unexpected edit" } as const;
  };
  const target = { cwd, generation, expectedTip };
  const result = await runBoardAction(edit, target, approve, author);
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  const landed = result.value.sha;
  assert.deepEqual(result.attemptedBy, actor);
  assert.equal(record.tip(), landed);
  record.changed(expectedTip, specPath, phasePath, workerPath);
  assert.partialDeepStrictEqual(record.doc(workerPath), { ...actor, mode: "execute", planVersion: 2 });
  assert.equal(reviews, 1);
  const retry = ["update", "alpha", "edit", "1.1", "Overwrite", "--from", "1"];
  const stale = await runBoardAction(retry, target, approve, author);
  assert(!stale.ok && stale.reason.includes("Refresh"));
  assert.equal(reviews, 1);
  assert.equal(record.tip(), landed);
  return landed;
}

function readBack(cwd: string, deps: ManagedBoardDeps, expectedTip: string) {
  const plans = readPlansAt(cwd, deps, now());
  assert(plans.record.kind === "read" && plans.record.live);
  assert.deepEqual(plans.record.view.tip, { kind: "at", sha: expectedTip });
  assert.equal(plans.pending, 0);
  const plan = plans.joined("alpha");
  assert.equal(plan?.spec.planVersion, 2);
  assert.deepEqual(plan?.phases.map(phase => phase.tasks), [
    [{ id: "1.1", text, done: false }], [{ id: "2.1", text: "Do the thing", done: false }],
  ]);
  const editor = planAuthorLine(cwd, deps.runner, plans, "alpha");
  assert.equal(editor, `Last plan change: v2 by spec-tests on ${actor.host} · codex/${codexSource.key} · session ${worker.id}`);
  return editor;
}

export async function boardActionChecks(repo: TestRepo, runner: Runner, seed: { main: string; tip: string }) {
  const pair = participants(repo, runner);
  const { cwd, generation, author, peer } = pair;
  const record = board(repo);
  assert.deepEqual(record.doc(META_PATH), { layout: RECORD_LAYOUT });
  await registrationRace(pair, record, seed.tip);
  const peerBlob = record.blob(peerPath);
  await refusedApprovals(pair, record);
  const landed = await approvedEdit(pair, record);
  assert.equal(record.blob(peerPath), peerBlob);
  readBack(cwd, author, landed);
  readBack(cwd, peer, landed);
  const end = await managedBoard(cwd, { action: "end", generation }, author);
  assert(end.ok && end.value.kind === "ended", JSON.stringify(end));
  assert.deepEqual(end.attemptedBy, actor);
  record.changed(landed, workerPath);
  assert.equal(record.origin("ls-tree", RECORD_REF, "--", workerPath), "");
  assert.equal(record.blob(peerPath), peerBlob);
  const ended = record.tip();
  const editor = readBack(cwd, peer, ended);
  assert.equal(record.origin("rev-parse", "main"), seed.main);
  assert.equal(repo.git("rev-parse", "HEAD"), seed.main);
  assert.equal(repo.git("status", "--porcelain"), "");
  assert.deepEqual(listOutbox(outboxDir(join(cwd, ".git"))), []);
  return { landed, ended, editor };
}
