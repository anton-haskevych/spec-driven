import { expect, test } from "bun:test";
import type { Result } from "../core/result";
import type { WorkerHandle } from "../crew/worker-ownership";
import { reconcileWorker } from "./support/crew/worker-reconcile";
import type { WorkerObservation } from "../crew/worker-observation";
import { observeWorker, type WorkerReads } from "../runtime/codex/worker-observe";
import observed from "./fixtures/codex-lifecycle/observed.json";

const source = { runtime: "codex", key: "home" } as const;
const handle: WorkerHandle = {
  session: { source, id: observed.threadId }, turn: observed.yielded.turnId,
  reservation: {
    repository: "repo", run: "checkout", generation: "run-1", launchKey: observed.ownershipKey,
    target: { kind: "execute", spec: "checkout", id: "3b" }, slot: 1,
    machine: "mac", user: "anton", source, cwd: observed.cwd, revision: "sha256:" + "a".repeat(64),
  },
};
const owned = { state: "owned", handle } as const;
const archive = { action: "archive", id: "archive-1" } as const;
const interrupt = { action: "interrupt", id: "stop-1" } as const;
const facts = { kind: "execute", tree: observed.cwd, dirty: false, pushed: true, handedOff: true, claimLive: false } as const;
const report = "Crew: needs you 0 · next nothing";
const done = { id: handle.turn, status: "completed" };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const lost = { ok: false, reason: "disconnected" } as const;
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, nextCursor });
const message = (id: string, text: string, phase: string | null = "final_answer") =>
  ({ turnId: handle.turn, item: { type: "agentMessage", id, phase, text } });
const thread = (status: unknown = { type: "idle" }) => ({ thread: {
  id: observed.threadId, cwd: observed.cwd, status, updatedAt: 120, parentThreadId: null, forkedFromId: null,
} });

type Request = Parameters<WorkerReads["read"]>[0];
function native(request: Request): Result<unknown> {
  switch (request.method) {
    case "thread/read": return ok(thread());
    case "thread/turns/list": return ok(page([done]));
    case "thread/items/list": return ok(page([message("msg", report)]));
    case "thread/backgroundTerminals/list": return ok(observed.yielded.finalTerminals);
  }
}

function reads(patch: Partial<WorkerReads> = {}): WorkerReads {
  return {
    handle: structuredClone(handle),
    read: async (request) => native(request),
    processes: async () => ok({ handle, foreground: "clear", descendants: "clear" }),
    closeOut: async () => ok({ handle, facts }),
    ...patch,
  };
}

async function observe(port: WorkerReads): Promise<WorkerObservation> {
  const result = await observeWorker(handle, port);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

test("a resumed user turn on the same thread prevents reading its report or authorizing control", async () => {
  const calls: string[] = [];
  const port = reads({ read: async (request) => {
    calls.push(request.method);
    if (request.method !== "thread/turns/list") return native(request);
    return ok(request.cursor ? page([done]) : page([{ ...done, id: "later" }], "prior"));
  } });
  const result = await observe(port);
  expect(result.newestTurn).toBe("later");
  expect(result.completion).toBeUndefined();
  expect(calls).not.toContain("thread/items/list");
  expect(reconcileWorker(owned, result, archive)).toMatchObject({ kind: "attention", worker: { state: "superseded" } });
});

test("an interrupted turn with a surviving yielded terminal keeps the reservation", async () => {
  const result = await observe(reads({ read: async (request) => {
    if (request.method === "thread/backgroundTerminals/list") return ok(observed.yielded.initialTerminals);
    if (request.method === "thread/turns/list") return ok(page([{ ...done, status: observed.yielded.turnAfterInterrupt }]));
    return native(request);
  } }));
  expect(result).toMatchObject({ activity: "interrupted", children: { yielded: "present" } });
  expect(reconcileWorker(owned, result, archive)).toMatchObject({ capacity: "hold", reason: "process cleanup unverified" });
});

test("the newest owned final report enters close-out after complete descending pagination", async () => {
  const requests: Request[] = [];
  const result = await observe(reads({ read: async (request) => {
    requests.push(request);
    if (request.method !== "thread/items/list") return native(request);
    return ok(request.cursor ? page([message("final", report), message("older", "old")])
      : page([message("comment", "unrelated", "commentary"), message("plain", "no phase", null)], "next"));
  } }));
  expect(requests.every((r) => r.threadId === handle.session.id)).toBe(true);
  expect(requests.filter((r) => r.method === "thread/items/list")).toMatchObject([
    { turnId: handle.turn, sortDirection: "desc" }, { turnId: handle.turn, sortDirection: "desc", cursor: "next" },
  ]);
  expect(result.completion?.text).toBe(report);
  expect(result.control).toBeUndefined();
  expect(reconcileWorker(owned, result, archive)).toMatchObject({ kind: "control", request: archive });
});

test("a continuation during close-out invalidates the earlier report even on the same timestamp", async () => {
  let resumed = false;
  const result = await observe(reads({
    closeOut: async () => { resumed = true; return ok({ handle, facts }); },
    read: async (request) => resumed && request.method === "thread/turns/list"
      ? ok(page([{ id: "new", status: "inProgress" }], "prior")) : native(request),
  }));
  expect(result.completion).toBeUndefined();
  expect(reconcileWorker(owned, result, interrupt)).toMatchObject({ kind: "attention", worker: { state: "superseded" } });
});

test("active attention prevents interrupt and never invents a response", async () => {
  const cases = [
    [observed.attention.observation.status, "input"],
    [{ type: "active", activeFlags: ["waitingOnApproval"] }, "approval"],
    [{ type: "systemError" }, "error"],
    [{ type: "active", activeFlags: [] }, undefined],
  ] as const;
  for (const [status, attention] of cases) {
    const result = await observe(reads({ read: async (request) => {
      if (request.method === "thread/read") return ok(thread(status));
      if (request.method === "thread/turns/list") return ok(page([{ ...done, status: "inProgress" }]));
      return lost;
    } }));
    expect(result.attention).toBe(attention);
    expect(reconcileWorker(owned, result, interrupt).kind).toBe(attention ? "attention" : "control");
  }
});

test("foreign or changed worker bindings cannot authorize reads", async () => {
  for (const patch of [
    { turn: "other" }, { session: { ...handle.session, source: { ...source, key: "elsewhere" } } },
    { reservation: { ...handle.reservation, machine: "other" } }, { reservation: { ...handle.reservation, generation: "old" } },
  ]) {
    let calls = 0;
    const port = reads({ handle: { ...handle, ...patch }, read: async () => { calls++; return lost; } });
    expect((await observeWorker(handle, port)).ok).toBe(false);
    expect(calls).toBe(0);
  }
  const port = reads({ read: async (request) => { port.handle.turn = "other"; return native(request); } });
  expect((await observeWorker(handle, port)).ok).toBe(false);
});

function reply(method: Request["method"], value: unknown) {
  return reads({ read: async (r) => r.method === method ? ok(value) : native(r) });
}

test("unloaded, wrong, partial, malformed or ambiguous native evidence blocks control", async () => {
  for (const patch of [{ id: "other" }, { cwd: "/wrong" }, { forkedFromId: "earlier" },
    { status: { type: "notLoaded" } }, { status: { type: "active", activeFlags: ["new"] } }]) {
    const port = reply("thread/read", { thread: { ...thread().thread, ...patch } });
    expect((await observeWorker(handle, port)).ok).toBe(false);
  }
  for (const value of [page([]), page([{ ...done, id: "other" }]), page([done, done]), page([{ ...done, status: "new" }]),
    page([{ ...done, status: "inProgress" }]), page([done, { id: "prior", status: "inProgress" }])]) {
    expect((await observeWorker(handle, reply("thread/turns/list", value))).ok).toBe(false);
  }
  const item = message("id", report);
  for (const value of [{ data: [item] }, page([item, item]), page([{ ...item, turnId: "later" }]), page([item], ""),
    page([message("id", report, "unknown")]), page(Array.from({ length: 101 }, (_, i) => message(String(i), report)))]) {
    expect((await observeWorker(handle, reply("thread/items/list", value))).ok).toBe(false);
  }
});

test("pagination rejects cursor loops, missing terminal coverage and endless new cursors", async () => {
  for (const repeat of [true, false]) {
    let calls = 0;
    const port = reads({ read: async (r) => {
      if (r.method !== "thread/backgroundTerminals/list") return native(r);
      calls++;
      return ok(page([], repeat ? "same" : String(calls)));
    } });
    expect((await observeWorker(handle, port)).ok).toBe(false);
    expect(calls).toBe(repeat ? 2 : 20);
  }
  expect((await observeWorker(handle, reply("thread/backgroundTerminals/list", { data: [] }))).ok).toBe(false);
});

test("an empty terminal list alone cannot prove foreground or descendant cleanup", async () => {
  for (const processes of [lost, ok({ handle, foreground: "clear", descendants: "present" } as const),
    ok({ handle: { ...handle, turn: "later" }, foreground: "clear", descendants: "clear" } as const)]) {
    const result = await observe(reads({ processes: async () => processes }));
    expect(reconcileWorker(owned, result, archive)).toMatchObject({ kind: "attention", reason: "process cleanup unverified" });
  }
});

test("only verified Git evidence and a report qualify for archive", async () => {
  const port = reply("thread/items/list", page([message("id", report, null)]));
  for (const proof of [lost, ok({ handle: { ...handle, turn: "old" }, facts })]) {
    const result = await observe({ ...port, closeOut: async () => proof });
    expect(reconcileWorker(owned, result, archive).kind).toBe("attention");
  }
  const local = await observe({ ...port, closeOut: async () => ok({ handle, facts: { ...facts, pushed: false } }) });
  expect(reconcileWorker(owned, local, archive)).toMatchObject({ kind: "close-out", verdict: { kind: "missing" } });
  const result = await observe(reply("thread/items/list", page([message("id", report, "commentary")])));
  expect(result.completion).toBeUndefined();
});

test("disconnect, thrown read and stalled response all retain the slot", async () => {
  const stalled = Promise.withResolvers<Result<unknown>>();
  const stop = new AbortController();
  const waiting = observeWorker(handle, reads({ read: async () => stalled.promise }), stop.signal);
  stop.abort();
  expect((await waiting).ok).toBe(false);
  stalled.resolve(ok(thread()));
  for (const read of [async () => lost, async () => { throw Error("gone"); }]) {
    expect((await observeWorker(handle, reads({ read }))).ok).toBe(false);
  }
});

test("terminal pagination accounts for later pages and never fabricates completion for failed work", async () => {
  const result = await observe(reads({ read: async (r) => {
    if (r.method === "thread/turns/list") return ok(page([{ ...done, status: "failed" }]));
    if (r.method === "thread/backgroundTerminals/list") return ok(r.cursor ? observed.yielded.initialTerminals : page([], "second"));
    return native(r);
  } }));
  expect(result).toMatchObject({ activity: "failed", children: { yielded: "present" } });
  expect(result.completion).toBeUndefined();
  expect(reconcileWorker(owned, result, archive).kind).toBe("attention");
});

test("late attention or metadata drift fences a report", async () => {
  for (const patch of [{ updatedAt: 121 }, { status: { type: "systemError" } }]) {
    let calls = 0;
    const port = reads({ read: async (r) => r.method === "thread/read" && calls++ > 0
      ? ok({ thread: { ...thread().thread, ...patch } }) : native(r) });
    const result = await observeWorker(handle, port);
    if ("updatedAt" in patch) expect(result.ok).toBe(false);
    else {
      expect(result).toMatchObject({ ok: true, value: { attention: "error" } });
      if (result.ok) expect(result.value.completion).toBeUndefined();
    }
  }
});
