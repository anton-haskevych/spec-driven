import { afterEach, beforeEach, expect, test } from "bun:test";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument, type ReservedWorker } from "../crew/reservations-document";
import type { WorkerControlPort } from "./support/crew/worker-control";
import type { WorkerTrialConnection } from "./support/runtime/codex/worker-trial";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { bindProcessFixture } from "./worker-process-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-cleanup-"); });
afterEach(() => tree.cleanup());

async function confirmed(mode: "foreground" | "yielded" = "foreground") {
  const f = workerPassFixture(tree);
  const { branch, base, head: launchedFrom } = f.choice.assignment;
  const head = "a".repeat(40);
  const ref = "refs/heads/" + branch;
  const git = { publishedHead: head, subject: "[handoff] alpha: phase 1", ancestor: 0, origin: base.url };
  f.input.runner = gitStub({ commonDir: f.controller.common, answers: [
    [["git", "remote", "get-url", "--all", "origin"], { get stdout() { return git.origin; } }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", launchedFrom, head], { get code() { return git.ancestor; } }],
    [["git", "--no-replace-objects", "log", "-1", "--format=%s", head], { get stdout() { return git.subject; } }],
    [["git", "ls-remote", "--refs", "origin", ref], { get stdout() { return git.publishedHead + "\t" + ref; } }],
  ] });
  await f.approve();
  const result = await f.pass();
  if (!result.ok || !("follow" in result) || result.value.kind !== "wait") throw Error("missing owned follow-up");
  const { handle } = result.value.worker;
  const handoff = { handle, head };
  const archives: Parameters<WorkerControlPort["control"]>[0][] = [];
  const cleanup: NonNullable<WorkerTrialConnection["cleanup"]> = {
    handoff: async () => ({ ok: true, value: handoff }),
    async archive(request) {
      archives.push(request);
      return { ok: true, value: { ...request, outcome: "acknowledged" } };
    },
  };
  f.transport.cleanup = cleanup;
  const processes = bindProcessFixture(f, handle, mode);
  function complete() {
    f.native.state.status = "completed";
    f.sample.checkouts[0]!.assignment.head = head;
    f.sample.inputs.worktrees[0]!.head = head;
  }
  return { ...f, processes, follow: result.follow, handle, archives, cleanup, handoff, git, complete };
}

test("one confirmed pass closes only the exact completed worker after an acknowledged archive", async () => {
  const f = await confirmed();
  f.processes.item.command = "/bin/zsh -c '" + f.processes.item.command + "'";
  f.complete();
  expect(await f.follow("observe")).toMatchObject({ value: {
    kind: "close-out", capacity: "hold", verdict: { kind: "ok" },
  } });
  expect(f.archives).toBeEmpty();
  const file = stateDirIn(f.controller.common, "crew", "reservations.json");
  const archive = f.cleanup.archive;
  let during: ReturnType<typeof reservationDocument>;
  f.cleanup.archive = async (...args) => {
    during = reservationDocument(readIfPresent(file) ?? "", f.controller.common);
    return archive(...args);
  };
  expect(await f.follow("archive")).toMatchObject({ ok: true, value: {
    kind: "closed", capacity: "release", verdict: { kind: "ok", report: "Crew: needs you 0 · next nothing" },
  } });
  expect(f.archives).toEqual([{ action: "archive", id: expect.any(String), handle: f.handle }]);
  expect(during).toEqual([{ state: "archive-pending", handle: f.handle, pending: { action: "archive", id: f.archives[0]!.id } }]);
  expect(await f.stored()).toBeEmpty();
  expect((await f.pass()).ok).toBeFalse();
  expect((await f.follow("archive")).ok).toBeFalse();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test.each(["foreground", "yielded"] as const)("a retained or unverifiable %s process blocks archive after close-out", async mode => {
  const f = await confirmed(mode);
  f.complete();
  expect(await f.follow("observe")).toMatchObject({ value: { kind: "close-out", capacity: "hold" } });
  const { listing, rows } = f.processes;
  listing.stdout += mode === "foreground" ? rows[0] : rows[1]!.replace("/trial/bun", "/unknown/bun");
  expect(await f.follow("archive")).toMatchObject({
    value: { capacity: "hold", reason: "process cleanup unverified" },
    turn: { children: { yielded: "clear", foreground: mode === "foreground" ? "present" : "unknown" } },
  });
  expect(f.archives).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});

test.each(["foreground", "yielded"])("an unverified %s command holds the slot even with an empty terminal list", async mode => {
  const f = await confirmed();
  f.complete();
  const request = f.native.ports.request;
  f.native.ports.request = async (call, signal) => {
    if (call.method !== "thread/items/list") return request(call, signal);
    if (call.cursor) return request(call, signal);
    const item = { id: "other-exec", type: "commandExecution", cwd: f.handle.reservation.cwd,
      command: "bun process-tree.ts other", status: mode === "foreground" ? "inProgress" : "completed",
      processId: mode === "yielded" ? "53098" : null };
    return { ok: true, value: { data: [{ turnId: f.handle.turn, item }], nextCursor: "report" } };
  };
  expect(await f.follow("archive")).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" } });
  expect(f.archives).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});

type Fixture = Awaited<ReturnType<typeof confirmed>>;
const blocked: Record<string, (f: Fixture) => void> = {
  "a missing process receipt": f => { delete f.transport.processReceipt; },
  "a replaced ancestor": f => { f.processes.listing.stdout = f.processes.parent.replace("03:38:22", "03:38:24"); },
  "another worker's handoff": f => { f.handoff.handle = { ...f.handle, turn: "another" }; },
  "a different published head": f => { f.git.publishedHead = "b".repeat(40); },
  "a different spec": f => { f.git.subject = "[handoff] beta: phase 1"; },
  "a rewritten branch": f => { f.git.ancestor = 1; },
  "a changed origin": f => { f.git.origin = "/elsewhere"; },
  "a dirty checkout": f => { f.sample.checkouts[0]!.clean = false; },
  "a stale workspace": f => { f.sample.inputs.worktrees[0]!.head = f.choice.assignment.head; },
  "an outstanding phase claim": f => { f.sample.inputs.documents = [claimDocument({ ref: f.handle.session })]; },
  "a remote phase claim": f => {
    f.sample.inputs.remoteDocuments = [{ document: claimDocument(), holder: { user: "anton", host: "other" }, sha: "a".repeat(40) }];
  },
  "an occupied checkout": f => {
    const { snapshot } = f.sample.inputs;
    snapshot.sessions = [...snapshot.sessions, runtimeSession({ ...f.handle.session, id: "human" }, { cwd: f.handle.reservation.cwd + "/src" })];
  },
  "missing Claude coverage": f => {
    const { snapshot } = f.sample.inputs;
    snapshot.coverage = snapshot.coverage.filter(c => c.source.runtime !== "claude");
  },
  "a remaining descendant": f => { f.processes.listing.stdout += f.processes.rows[2]; },
  "an interrupted worker": f => { f.native.state.status = "interrupted"; },
  "a failed worker": f => { f.native.state.status = "failed"; },
};
for (const [name, change] of Object.entries(blocked)) {
  test(name + " prevents archive and preserves the configured slot", async () => {
    const f = await confirmed();
    f.complete();
    change(f);
    expect(await f.follow("archive")).toMatchObject({ value: { capacity: "hold" } });
    expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
    expect(f.archives).toBeEmpty();
  });
}

test.each(["lost", "mismatched", "unloaded", "child"])("archive holds capacity without retry on %s evidence", async fault => {
  const f = await confirmed();
  f.complete();
  const archive = f.cleanup.archive;
  f.cleanup.archive = async (request, signal) => {
    const reply = await archive(request, signal);
    if (fault === "lost") throw Error("response lost");
    if (fault === "mismatched") return { ok: true, value: { ...request, id: "different", outcome: "acknowledged" } };
    if (fault === "unloaded") f.native.state.loaded = false;
    if (fault === "child") f.processes.listing.stdout += f.processes.rows[2];
    return reply;
  };
  f.native.calls.length = 0;
  for (const action of ["archive", "observe", "archive"] as const) {
    expect(await f.follow(action)).toMatchObject({ value: { capacity: "hold" } });
  }
  expect(f.archives).toHaveLength(1);
  expect(f.native.calls.some(c => c.method === "thread/resume")).toBeFalse();
  expect(await f.stored()).toMatchObject([{ handle: f.handle, pending: { action: "archive" } }]);
  if (fault === "child") {
    f.processes.listing.stdout = f.processes.parent;
    expect(await f.follow("observe")).toMatchObject({ value: { capacity: "release" } });
    expect(f.archives).toHaveLength(1);
  }
});

test.each(["before", "during"])("a human turn %s archive permanently supersedes the reservation", async stage => {
  const f = await confirmed();
  f.complete();
  const archive = f.cleanup.archive;
  const board = f.world.board;
  f.native.calls.length = 0;
  f.world.board = async () => {
    const scans = f.native.calls.filter(c => c.method === "thread/items/list");
    if (stage === "before" && scans.length === 2) f.native.state.later = true;
    return board();
  };
  f.cleanup.archive = async (...args) => {
    if (stage === "during") f.native.state.later = true;
    return archive(...args);
  };
  expect(await f.follow("archive")).toMatchObject({ value: { capacity: "hold", reason: "unowned continuation" } });
  f.native.state.later = false;
  expect(await f.follow("archive")).toMatchObject({ value: { worker: { state: "superseded", handle: f.handle } } });
  expect(f.archives).toHaveLength(stage === "before" ? 0 : 1);
  expect(f.interrupts).toBeEmpty();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("a new pass with spare capacity cannot pick the same worker or its human continuation", async () => {
  const document = runText.replace("workers: 1", "workers: 2");
  const f = workerPassFixture(tree, undefined, document);
  await f.approve();
  const result = await f.pass();
  if (!result.ok || !("follow" in result) || result.value.kind !== "wait") throw Error("missing worker");
  const next = workerPassFixture(tree, undefined, document);
  next.controller.originalTurn = next.controller.selectionId = "another scheduling pass";
  expect((await next.pass()).ok).toBeFalse();
  f.native.state.later = true;
  expect(await result.follow("interrupt")).toMatchObject({ value: { reason: "unowned continuation" } });
  expect((await next.pass()).ok).toBeFalse();
  expect(await next.stored()).toMatchObject([{ state: "superseded", handle: result.value.worker.handle }]);
  expect(f.interrupts).toBeEmpty();
  expect(next.calls).toBeEmpty();
});

test("zero configured workers, a human claim, and a review hold each block a new execution", async () => {
  const zero = workerPassFixture(tree, undefined, runText.replace("workers: 1", "workers: 0"));
  expect((await zero.pass()).ok).toBeFalse();
  const f = workerPassFixture(tree);
  f.sample.inputs.documents = [claimDocument({ workspace: "/elsewhere" })];
  expect((await f.pass()).ok).toBeFalse();
  f.sample.inputs.documents = [];
  f.sample.projectShip = "hold-for-review";
  f.request.mode = "auto";
  f.state.request += " auto";
  f.state.answer = "Yes, resume in auto";
  expect((await f.pass()).ok).toBeFalse();
  expect([...f.calls, ...zero.calls]).toBeEmpty();
});

test("interrupt acknowledgement and clean processes cannot archive interrupted work", async () => {
  const f = await confirmed();
  f.native.state.actions = [{ ...f.processes.item, status: "failed", exitCode: null }];
  expect(await f.follow("interrupt")).toMatchObject({ value: { capacity: "hold", reason: "interrupted" } });
  expect(await f.follow("archive")).toMatchObject({ value: { capacity: "hold", reason: "interrupted" } });
  expect(await f.stored()).toMatchObject([{ state: "stopping", handle: f.handle }]);
  expect(f.archives).toBeEmpty();
  expect(f.interrupts).toHaveLength(1);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

async function interruptedArchive(f: Fixture) {
  f.complete();
  const board = f.world.board;
  f.world.board = async () => f.archives.length ? { ok: false, reason: "board disconnected" } : board();
  expect((await f.follow("archive")).ok).toBeFalse();
  f.world.board = board;
  const [worker] = await f.stored();
  if (worker?.state !== "archive-pending") throw Error("missing pending archive");
  expect(f.archives).toEqual([{ ...worker.pending, handle: f.handle }]);
  return worker;
}

test("an acknowledged archive survives a failed final board read and closes only after fresh checks", async () => {
  const f = await confirmed();
  const worker = await interruptedArchive(f);
  f.state.controllers.push(structuredClone(f.sample.current));
  f.native.calls.length = 0;
  expect((await f.follow("observe")).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
  f.state.controllers.pop();
  f.processes.listing.stdout += f.processes.rows[1];
  expect(await f.follow("observe")).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" } });
  expect(await f.stored()).toEqual([worker]);
  f.processes.listing.stdout = f.processes.parent;
  expect(await f.follow("observe")).toMatchObject({ value: { kind: "closed", capacity: "release" } });
  expect(await f.stored()).toBeEmpty();
  expect(f.archives).toHaveLength(1);
});

test.each(["rollback", "intent", "action", "slot", "launch", "turn", "head"])("archive recovery refuses %s drift after disconnect", async drift => {
  const f = await confirmed();
  const worker = await interruptedArchive(f);
  if (drift === "intent") worker.pending.id = "other";
  if (drift === "slot") worker.handle.reservation.slot++;
  if (drift === "launch") worker.handle.reservation.launchKey = "another-launch";
  if (drift === "turn") worker.handle.turn = "other";
  if (drift === "head") {
    const next = "b".repeat(40);
    f.git.publishedHead = f.handoff.head = next;
    f.sample.checkouts[0]!.assignment.head = f.sample.inputs.worktrees[0]!.head = next;
  }
  const workers: ReservedWorker[] = [worker];
  if (drift === "rollback") workers[0] = { state: "owned", handle: worker.handle };
  if (drift === "action") workers[0] = { state: "stopping", handle: worker.handle, pending: { ...worker.pending, action: "interrupt" } };
  tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
  f.native.calls.length = 0;
  expect((await f.follow("archive")).ok).toBeFalse();
  expect(f.archives).toHaveLength(1);
  expect(f.native.calls).toBeEmpty();
  expect(await f.stored()).toEqual(workers);
});

test("a continuation seen during a failed archive refresh invalidates its receipt", async () => {
  const f = await confirmed();
  const archive = f.cleanup.archive;
  f.cleanup.archive = async (...args) => {
    f.native.state.later = true;
    return archive(...args);
  };
  await interruptedArchive(f);
  f.native.state.later = false;
  expect(await f.follow("observe")).toMatchObject({ value: { capacity: "hold", reason: "control unconfirmed" } });
  expect(f.archives).toHaveLength(1);
  expect(await f.stored()).toMatchObject([{ state: "control-outcome-unknown", handle: f.handle }]);
});

test.each(["archive", "recovery"])("user work during the final %s refresh retains the exact slot", async stage => {
  const f = await confirmed();
  if (stage === "recovery") await interruptedArchive(f);
  else f.complete();
  const board = f.world.board;
  f.native.calls.length = 0;
  f.world.board = async () => {
    if (f.archives.length && f.native.calls.some(call => call.method === "thread/items/list")) f.native.state.later = true;
    return board();
  };
  expect(await f.follow(stage === "archive" ? "archive" : "observe")).toMatchObject({
    value: { capacity: "hold", reason: "unowned continuation" },
  });
  expect(await f.stored()).toMatchObject([{ state: "superseded", handle: f.handle }]);
  expect(f.archives).toHaveLength(1);
});

test("a released claim that returns during archive prevents slot release", async () => {
  const f = await confirmed();
  f.complete();
  const archive = f.cleanup.archive;
  f.cleanup.archive = async (...args) => {
    f.sample.inputs.documents = [claimDocument({ ref: f.handle.session })];
    return archive(...args);
  };
  expect((await f.follow("archive")).ok).toBeFalse();
  expect(await f.stored()).toMatchObject([{ state: "archive-pending", handle: f.handle }]);
  f.sample.inputs.documents = [];
  expect(await f.follow("archive")).toMatchObject({ value: { capacity: "hold", reason: "control unconfirmed" } });
  expect(f.archives).toHaveLength(1);
});

test("without a cleanup adapter the private trial cannot archive a completed turn", async () => {
  const f = await confirmed();
  f.complete();
  delete f.transport.cleanup;
  delete f.transport.processReceipt;
  expect((await f.follow("archive")).ok).toBeFalse();
  expect(await f.follow("observe")).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" } });
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
  expect(f.archives).toBeEmpty();
});
