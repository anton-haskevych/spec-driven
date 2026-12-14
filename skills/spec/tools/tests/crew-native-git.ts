import { positiveClose } from "./crew-positive-git";
import { machineIndex } from "../crew/machine-index";
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { nativeThread } from "./codex-fixture";
import { launch, restart, type Fixture } from "./crew-joined-refill-git";
import { releaseWorker } from "./crew-joined-work";
import { runtimeSession } from "./runtime-claim-factories";
import { processFixture } from "./worker-process-fixture";

export function nativeChecks(mode: "positive" | "native" | "lost" | "changed" | "replaced" | "floor", setup: () => Fixture,
  runner?: import("../core/run").Runner) {
  if (mode === "positive") {
    if (!runner) throw Error("missing isolated runner");
    return test("observed worker groups survive restart and close only after drain", () => positiveClose(setup(), runner), 600000);
  }
  test("native shutdown observes " + mode + " evidence without freeing an uncertain slot", async () => {
    const f = setup();
    const { state, calls, frames, hooks } = f.socket;
    if (f.crew.writer) writeFileSync(join(f.repo.origin, "spec-driven-worker-trial"), f.generation);
    for (const copy of f.workers.values()) copy.git("push", "-q", "origin", "HEAD");
    const handle = await launch(f);
    const enrolled = machineIndex(f.crew.machine.directory);
    expect(enrolled).toBeDefined();
    const copy = f.workers.get(basename(state.worker).slice(-1))!;
    f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "busy" })];
    state.report = (await releaseWorker(copy, handle, f)).report;
    f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "idle" })];
    if (f.crew.writer) f.crew.writerGeneration = f.generation;
    if (mode === "native") await ordinary(f);
    else {
      const tree = processFixture(handle);
      f.crew.processReceipt = tree.capture();
      tree.listing.stdout = tree.parent;
      state.actions = [tree.item];
      hooks.archived = () => { f.snapshot.sessions = [f.self]; };
      const fault = injectFault(f, mode);
      await f.invoke();
      expect(fault()).toBeTrue();
      expect(f.worker()?.state).not.toBe("owned");
      expect((await restart(f)).ok).toBeFalse();
    }
    expect(existsSync(f.file)).toBeTrue();
    expect(readdirSync(join(f.crew.machine.native.common, "spec-board")).filter(v => /\.(closed|archived)$/.test(v))).toBeEmpty();
    expect(calls.filter(m => m === "thread/archive")).toHaveLength(mode === "lost" || mode === "changed" ? 1 : 0);
    expect(calls).not.toContain("thread/resume");
    expect(frames).toHaveLength(1);
    expect(machineIndex(f.crew.machine.directory)).toEqual(enrolled);
    if (f.crew.machine.trial) expect(await f.crew.machine.retire?.()).toBeFalse();
  }, 300000);
}

function injectFault(f: Fixture, mode: "lost" | "changed" | "replaced" | "floor") {
  const { state, hooks } = f.socket;
  state.loseArchive = mode === "lost";
  let reads = 0, replaced = false;
  hooks.native = (method, params) => {
    if (method === "thread/list" && params.archived && params.includedThreadIds && state.archived && ++reads === 3)
      state.report = "Changed after archive\n" + state.report;
    if ((mode === "replaced" || mode === "floor") && !replaced && method === "thread/list" && params.ancestorThreadId
      && f.worker()?.state === "archive-pending") {
      const file = mode === "floor" ? join(f.crew.machine.native.common, "spec-board/writer-floor.json") : f.file;
      writeFileSync(file + ".copy", readFileSync(file));
      renameSync(file + ".copy", file);
      replaced = true;
    }
    return undefined;
  };
  return () => mode === "replaced" || mode === "floor" ? replaced : mode === "lost" ? state.archived : reads === 3;
}

async function ordinary(f: Fixture) {
  const { state, hooks, calls } = f.socket;
  const ids = ["recon", "layers", "protocol", "tests"];
  const root = f.snapshot.sessions.find(s => s.ref.id === state.workerId)!;
  f.snapshot.sessions = [...f.snapshot.sessions, ...ids.map(id => runtimeSession({ ...root.ref, id }, { parent: root.ref, cwd: state.worker }))];
  const child = (id: string) => ({ ...nativeThread(id, state.worker, state.workerId).thread,
    sessionId: state.workerId, ephemeral: false, createdAt: 1794225555 });
  const commands = ["bun test", "bun run typecheck"].map((command, index) => ({
    id: "exec-" + index, command, cwd: state.worker, type: "commandExecution", source: "agent",
    status: "completed", exitCode: 0, processId: null,
  }));
  state.actions = [...commands, ...ids.map(id => ({ id: "spawn-" + id, type: "collabAgentToolCall",
    tool: "spawnAgent", senderThreadId: state.workerId, receiverThreadIds: [id],
    status: "completed", agentsStates: { [id]: { status: "completed", message: "review" } } }))];
  const reads = new Set<string>();
  let terminal = true;
  hooks.native = (method, params) => {
    const id = String(params.threadId);
    if (method === "thread/loaded/list") return { data: [f.self.ref.id, state.workerId, ...ids], nextCursor: null };
    if (method === "thread/list" && params.ancestorThreadId === state.workerId && params.archived === false)
      return params.cursor ? { data: ids.slice(1).map(child), nextCursor: null } : { data: [child(ids[0]!)], nextCursor: "more" };
    if (!ids.includes(id)) return;
    reads.add(id + method);
    if (method === "thread/read") return { thread: child(id) };
    if (method === "thread/turns/list") return { data: [{ id: "turn-" + id, status: "completed", error: null }], nextCursor: null };
    if (method === "thread/items/list") return { data: [{ turnId: "turn-" + id,
      item: { id: "answer", type: "agentMessage", phase: "final_answer", text: "review" } }], nextCursor: null };
    if (method === "thread/backgroundTerminals/list") {
      if (terminal && id === "tests") return params.cursor ? { data: [{ processId: "42" }], nextCursor: null }
        : { data: [], nextCursor: "later" };
      return { data: [], nextCursor: null };
    }
  };
  const saved = readFileSync(f.file, "utf8");
  expect(await restart(f)).toMatchObject({ ok: true, value: expect.stringContaining("helper terminal present") });
  terminal = false;
  expect(await restart(f)).toMatchObject({ ok: true, value: expect.stringContaining("2 commands, 4 helpers, OS descendants unverified") });
  for (const id of ids) for (const method of ["thread/read", "thread/turns/list", "thread/items/list", "thread/backgroundTerminals/list"])
    expect(reads.has(id + method)).toBeTrue();
  expect(readFileSync(f.file, "utf8")).toBe(saved);
  expect(calls).not.toContain("thread/archive");
}
