import { expect } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { directChild, helperEvents } from "./crew-review-fixture";
import { nativeThread } from "./codex-fixture";
import type { Fixture } from "./crew-joined-refill-git";
import { runtimeSession } from "./runtime-claim-factories";

export function helpers(f: Fixture, prefix = "") {
  const { state, hooks } = f.socket;
  const roster = join(f.repo.root, "live.json");
  const root = f.snapshot.sessions.find(s => s.ref.id === state.workerId)!;
  const ids = ["recon", "architecture", "systems", "tests"].map(id => prefix + id);
  const unloaded = (id: string) => !!prefix && (state.archived || prefix === "worker2-" || id === ids[0]);
  const loaded = ids.filter(id => !unloaded(id));
  f.snapshot.sessions = [f.self, root, ...loaded.map(id =>
    runtimeSession({ ...root.ref, id }, { parent: root.ref, cwd: state.worker }))];
  writeFileSync(roster, JSON.stringify(f.snapshot));
  hooks.archived = () => {
    f.snapshot.sessions = [f.self];
    writeFileSync(roster, JSON.stringify(f.snapshot));
  };
  const child = (id: string) => ({ ...(prefix ? directChild(id, state.workerId, state.worker)
    : nativeThread(id, state.worker, state.workerId).thread),
    sessionId: unloaded(id) ? id : state.workerId, ephemeral: false, createdAt: 1794225555,
    status: { type: state.archived || unloaded(id) ? "notLoaded" : "idle" } });
  const spawns = ids.map(id => ({ id: "spawn-" + id, type: "collabAgentToolCall", prompt: "Review " + id,
    tool: "spawnAgent", senderThreadId: state.workerId, receiverThreadIds: [id],
    status: "completed", agentsStates: { [id]: { status: "completed", message: "review" } } }));
  state.actions.splice(state.actions.length - 1, 0, ...(prefix ? helperEvents(state.workerId, ids) : spawns));
  const checked = new Set<string>();
  const stateOf = { changed: false };
  hooks.native = (method, params) => {
    if (method === "thread/list" && params.ancestorThreadId === state.workerId)
      return { data: state.archived === params.archived ? ids.map(id => prefix
        ? { ...child(id), threadSource: null, forkedFromId: null, sessionId: id } : child(id)) : [], nextCursor: null };
    if (method === "thread/loaded/list") return { data: state.archived ? [f.self.ref.id] : [f.self.ref.id, state.workerId, ...loaded],
      nextCursor: state.incomplete ? "" : null };
    const id = String(params.threadId);
    if (!ids.includes(id)) return;
    if (method === "thread/read") return { thread: child(id) };
    if (method === "thread/turns/list") return { data: [{ id: "turn-" + id, rootTurnId: state.turn, status: "completed", completedAt: 1794225600, error: null }], nextCursor: null };
    if (method === "thread/items/list") {
      if (state.archived) checked.add(id);
      return { nextCursor: null, data: [{ id: "answer", type: "agentMessage", phase: "final_answer", text: stateOf.changed ? "different" : "review" },
        prefix ? { id: "why", type: "reasoning" } : { id: "input", type: "userMessage", content: [{ type: "text", text: "Review " + id }] }]
        .map(item => ({ turnId: "turn-" + id, item })) };
    }
    if (method === "thread/backgroundTerminals/list" && !state.archived && !unloaded(id)) return { data: [], nextCursor: null };
  };
  return { roster, checked, stateOf };
}

// The host boundary supplies group membership. The lifetime belongs to a
// finite Bun child that exits on its own, with no detached process or signal.
export async function finiteChild(root: string) {
  const ready = join(root, "child-ready");
  const done = join(root, "child-finish");
  const script = `import { existsSync, writeFileSync } from "node:fs";
    writeFileSync(process.argv[1], String(process.pid));
    const end = Date.now() + 240000;
    while (!existsSync(process.argv[2]) && Date.now() < end) await Bun.sleep(100);
    writeFileSync(process.argv[1], "finished");`;
  const child = Bun.spawn([process.execPath, "-e", script, ready, done], {
    cwd: root, stdin: "ignore", stdout: "ignore", stderr: "inherit", env: { HOME: root },
  });
  while (!existsSync(ready) && child.exitCode === null) await Bun.sleep(20);
  expect(child.exitCode).toBeNull();
  return { child, ready, async finish() { writeFileSync(done, "done"); expect(await child.exited).toBe(0); } };
}
