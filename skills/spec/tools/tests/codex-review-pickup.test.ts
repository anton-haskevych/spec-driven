import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps } from "../runtime/codex/entry";
import { pendingPickup, pickupFile, recordPickup } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { fixtureObserver, nativeThread, pilotRunner } from "./codex-fixture";
import { own, plan, planningRequest, research, stub } from "./planning-fixture";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const head = "a".repeat(40);
let pilot: Tree;
let original: Tree;
let cwd: string;
let deps: CodexEntryDeps;
let threads: Record<string, ReturnType<typeof nativeThread>>;
let calls: string[];
let prompt: unknown;
let first: string;
let lost: string;
let blocked: string | undefined;
let during: (method: string) => void;

const request: ProbeRpc["request"] = async (method, params) => {
  calls.push(method);
  if (method === "thread/start") threads.reviewer = nativeThread("reviewer", cwd);
  if (method === "turn/start") {
    prompt = params.input;
    const busy = { type: "active", activeFlags: [] };
    if (lost === method) threads.reviewer!.thread.status = busy;
  }
  during(method);
  if (method === lost) return { ok: false, reason: "disconnected" };
  switch (method) {
    case "thread/start": return { ok: true, value: { cwd, ...threads.reviewer } };
    case "turn/start": return { ok: true, value: { turn: { id: first, status: "inProgress" } } };
    case "thread/read": {
      const session = threads[String(params.threadId)];
      if (!session || !params.includeTurns) return { ok: true, value: session };
      return { ok: true, value: { thread: { ...session.thread, turns: [{ id: first, status: "inProgress",
        items: [{ id: "message", type: "userMessage", content: prompt }] }] } } };
    }
    case "thread/turns/list": return { ok: true, value: { data: [{ id: first, status: "inProgress" }], nextCursor: null } };
    case "thread/items/list": return { ok: true, value: { data: [{ turnId: first, item: { id: "message", type: "userMessage", content: prompt } }] } };
    default: throw Error("unexpected method " + method);
  }
};

beforeEach(() => {
  original = createTree();
  pilot = createTree();
  cwd = realpathSync(pilot.root);
  mkdirSync(join(cwd, ".git"));
  stub(pilot);
  research(pilot);
  plan(pilot);
  threads = { [own]: nativeThread(own, cwd) };
  calls = [];
  prompt = undefined;
  lost = "";
  first = "requested";
  blocked = undefined;
  during = () => {};
  const git = pilotRunner(cwd, original.root, head);
  deps = {
    env: { CODEX_THREAD_ID: own }, assets: { root, version: "test", revision: "expected" },
    runner: { run(argv, options) {
      if (argv[2] === "ls-files") return { code: 0, stdout: "H docs/specs/cart-totals/progress.md\0", stderr: "" };
      return git.run(argv, options);
    } },
    now: () => "2026-12-11T22:00:00Z", observe: fixtureObserver(threads, []),
    checkPlanning: () => blocked, connectReview: async () => ({ ok: true, value: { close() {}, request } }),
  };
});
afterEach(() => { original.cleanup(); pilot.cleanup(); });

const file = () => pickupFile(cwd, deps.runner);
const review = () => planningRequest("review", root, cwd, original.root);
const outgoing = () => runCodexEntry({ ...review(), continueAt: head }, deps);
const incoming = () => runCodexEntry({ ...review(), skill: join(root, "skills/spec/SKILL.md") },
  { ...deps, env: { CODEX_THREAD_ID: "reviewer" } });
const launches = () => calls.filter((method) => method.endsWith("/start"));

test("an author that becomes a delegate while connecting cannot request a review", async () => {
  const connect = deps.connectReview!;
  deps.connectReview = (endpoint) => {
    threads[own] = nativeThread(own, cwd, "parent");
    return connect(endpoint);
  };
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual([]);
  expect(pendingPickup(file())).toBeUndefined();
});

test.each(["authority", "competitor", "author", "reviewer", "receipt", "package"])("changed %s during review creation prevents the first turn", async (change) => {
  during = (method) => {
    if (method !== "thread/start") return;
    if (change === "authority") blocked = "board activated";
    if (change === "competitor") threads.competitor = nativeThread("competitor", cwd);
    if (change === "author") delete threads[own];
    if (change === "reviewer") threads.reviewer!.thread.status = { type: "systemError" };
    if (change === "receipt") recordPickup(file(), { ...pendingPickup(file())!, head: "b".repeat(40) });
    if (change === "package") deps.assets.revision = "different";
  };
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual(["thread/start"]);
  expect(pendingPickup(file())?.head).toBe(change === "receipt" ? "b".repeat(40) : head);
  blocked = undefined;
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual(["thread/start"]);
});

test("a board change discovered while scanning the new thread prevents review", async () => {
  const observe = deps.observe;
  deps.observe = async (input) => {
    const report = await observe(input);
    if (threads.reviewer) blocked = "board activated";
    return report;
  };
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual(["thread/start"]);
});

test("a resumed author cannot authorize pickup by moving to another checkout", async () => {
  expect((await outgoing()).ok).toBe(true);
  threads[own] = nativeThread(own, realpathSync(original.root));
  threads[own]!.thread.status = { type: "systemError" };
  expect((await incoming()).ok).toBe(false);
  expect(pendingPickup(file())?.orientation).toBeUndefined();
});

test("a delegate becoming busy while checking planning blocks thread creation", async () => {
  threads.recon = nativeThread("recon", cwd, own);
  deps.checkPlanning = () => {
    threads.recon!.thread.status = { type: "systemError" };
    return undefined;
  };
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual([]);
});

test("an existing native root cannot be recycled to review a new plan", async () => {
  threads.reviewer = nativeThread("reviewer", original.root);
  expect((await outgoing()).ok).toBe(false);
  expect(launches()).toEqual(["thread/start"]);
});

test("an interrupted review can be inspected and picked up only with current project authority", async () => {
  lost = "turn/start";
  expect((await outgoing()).ok).toBe(false);
  during = (method) => { if (method === "thread/items/list") blocked = "board activated"; };
  expect((await outgoing()).ok).toBe(false);
  expect((await incoming()).ok).toBe(false);
  expect(pendingPickup(file())?.orientation).toBeUndefined();
  during = () => {};
  blocked = undefined;
  expect(await outgoing()).toMatchObject({ ok: true, value: expect.stringContaining("Existing local review") });
  expect(pendingPickup(file())?.reviewTurn).toBe(first);
  expect(await incoming()).toMatchObject({ ok: true, value: expect.stringContaining("Whole-spec council first") });
  expect(launches()).toEqual(["thread/start", "turn/start"]);
});

test("matching prompt text on a different first turn cannot replace an acknowledged request", async () => {
  expect((await outgoing()).ok).toBe(true);
  first = "substituted";
  expect((await outgoing()).ok).toBe(false);
  expect((await incoming()).ok).toBe(false);
  expect(pendingPickup(file())?.orientation).toBeUndefined();
  first = "requested";
  expect((await incoming()).ok).toBe(true);
});

test.each(["stale", "replacement", "turn"])("missed review acknowledgement holds on %s evidence", async change => {
  lost = "turn/start";
  expect((await outgoing()).ok).toBeFalse();
  const original = pendingPickup(file())!;
  if (change === "stale") threads.reviewer!.thread.status = { type: "idle" };
  let items = 0;
  during = method => {
    if (method !== "thread/items/list" || ++items !== 2) return;
    if (change === "replacement") recordPickup(file(), { ...original, successor: "replacement" });
    if (change === "turn") first = "new-turn";
  };
  expect((await outgoing()).ok).toBeFalse();
  expect(pendingPickup(file())).toEqual(change === "replacement" ? { ...original, successor: "replacement" } : original);
  expect(launches()).toEqual(["thread/start", "turn/start"]);
});
