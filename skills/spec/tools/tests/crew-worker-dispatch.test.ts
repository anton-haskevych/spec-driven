import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { confirmationFile } from "./support/runtime/codex/crew-entry-control";
import { writerInstance } from "../runtime/codex/writer-instance";
import { installedFixture } from "./installed-worker-fixture";
import { observeInstalledCrewWorker, runInstalledCrewWorker } from "./support/runtime/codex/crew-worker";
import { workerSender } from "./support/runtime/codex/crew-worker-host";
import { connectProbeRpc, sendRpcFrame } from "../runtime/codex/probe-rpc";
import { observeRestartedWorker } from "./support/runtime/codex/worker-restart";
import { capacityFixture, exclusive } from "./crew-capacity-fixture";
import { recordDelegation } from "./crew-delegation-fixture";
import { lease } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let registry: ReturnType<typeof capacityFixture>;
beforeEach(() => {
  tree = createTree("dispatch-");
  registry = capacityFixture(tree);
});
afterEach(() => {
  tree.cleanup();
  expect(registry.attempts).toBeEmpty();
});

function controller() {
  const { common, cwd: projectDir, runner, worker: path } = registry;
  const base = { branch: "main", url: "/origin", head: "b".repeat(40) };
  const f = workerPassFixture(tree, { common, projectDir, runner }, runText, { path, base, head: "a".repeat(40) });
  f.authority.read = exclusive(registry);
  return f;
}

async function disconnect(f: ReturnType<typeof controller>, frames: string[]) {
  const socket = tree.root + "/w";
  const server = Bun.serve({
    unix: socket,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("invalid", { status: 400 }); },
    websocket: {
      message(ws, data) {
        const { method, id } = JSON.parse(String(data));
        if (method === "initialize") ws.send(JSON.stringify({ id, result: {} }));
        else if (method === "turn/start") {
          frames.push(String(data));
          ws.close();
        }
      },
    },
  });
  try {
    const rpc = unwrap(await connectProbeRpc({ url: "ws+unix://" + socket, timeoutMs: 2000 }, () => {}));
    try {
      const send = f.ports.codex.request;
      const outbound = workerSender(rpc, f.controller, () => true);
      f.ports.codex.request = (call, signal, accepted) => call.method === "turn/start"
        ? outbound(call, signal, accepted) : send(call, signal);
      return await f.pass();
    } finally { rpc.close(); }
  } finally { server.stop(true); }
}

async function lost(mode: "socket" | "sent" | "refused" | "duplicate" | "silent" = "sent") {
  const f = controller();
  const marker = confirmationFile(f.controller, unwrap(await f.authority.read("registered", lease)).controllers[0]!);
  const file = stateDirIn(registry.common, "crew", "reservations.json");
  const rows = () => reservationDocument(readFileSync(file, "utf8"), registry.common);
  await f.approve();
  const seen = recordDelegation(f);
  const send = f.ports.codex.request;
  const frames: string[] = [];
  if (mode !== "socket") f.ports.codex.request = async (call, signal, accepted) => {
    if (call.method !== "turn/start") return send(call, signal);
    const { method, ...params } = call;
    sendRpcFrame({ send(frame) {
      if (mode === "refused") throw Error("closed before send");
      frames.push(frame);
    } }, { id: 7, method, params }, mode === "silent" ? undefined : accepted);
    if (mode === "duplicate") accepted?.(frames[0]!);
    throw Error("response lost");
  };
  const result = mode === "socket" ? await disconnect(f, frames) : await runInstalledCrewWorker(f.request, installedFixture(f).read);
  expect(result).toMatchObject({ ok: false, capacity: "hold" });
  expect(seen.reads).toBe(1);
  expect(frames).toHaveLength(mode === "refused" ? 0 : 1);
  const partial = rows()?.[0];
  if (partial?.state !== "outcome-unknown" || !partial.session) throw Error("missing partial");
  const { reservation, session } = partial;
  const handle = { reservation, session, turn: f.ack.id };
  const input = frames[0] ? JSON.parse(frames[0]).params.input : JSON.parse(readFileSync(marker + ".qualification", "utf8")).qualification.binding.input;
  return { file, marker, rows, partial, handle, name: f.calls.find(c => c.method === "thread/name/set")?.name, input, frames, f };
}

type Loss = Awaited<ReturnType<typeof lost>>;
type Host = Parameters<typeof observeRestartedWorker>[2];

function reconnect(loss: Loss, current = controller()) {
  const { handle, name, input } = loss;
  current.state.question = loss.f.state.question;
  current.controller.selectionId = "answer";
  current.request.action = "confirm-resume";
  current.native.state.loaded = true;
  current.native.state.actions = [{ type: "userMessage", id: "original", content: input }];
  const snapshot = current.sample.inputs.snapshot;
  snapshot.sessions = [...snapshot.sessions, runtimeSession(handle.session, { cwd: handle.reservation.cwd, status: "busy" })];
  const host: Host = {
    controller: current.controller, world: current.world, runner: current.input.runner,
    async observe(call, signal) {
      const reply = await current.native.ports.request(call, signal);
      if (call.method === "thread/read") return { ok: true, value: { thread: { ...current.native.thread(), name } } };
      return reply;
    },
  };
  return { host, current, observe: () => observeRestartedWorker(current.request, current.authority, host) };
}

test.each(["fresh", "same", "socket"])("%s controller recovers exactly one dispatched turn after reply loss", async mode => {
  const loss = await lost(mode === "socket" ? "socket" : "sent");
  expect(JSON.parse(readFileSync(loss.marker + ".sent", "utf8")).frame).toBe(loss.frames[0]);
  const f = reconnect(loss, mode === "same" ? loss.f : controller());
  delete f.current.authority.delegation;
  const worker = { state: "owned", handle: loss.handle } as const;
  const snapshot = f.current.sample.inputs.snapshot;
  const helper = runtimeSession({ source: LOCAL_CODEX, id: "recon" },
    { parent: loss.handle.session, cwd: loss.handle.reservation.cwd, status: "busy" });
  registry.live.snapshot.sessions = snapshot.sessions = [...snapshot.sessions, helper];
  const installed = installedFixture(f.current, f.current.authority, f.host.observe);
  const recovered = await observeInstalledCrewWorker(f.current.request, undefined, installed.read);
  expect(recovered).toMatchObject({ ok: true, value: { kind: "wait", capacity: "hold", worker } });
  expect(installed.events).toEqual({ opens: 1, closes: 1, unexpected: 0, sends: 0 });
  expect(loss.rows()).toEqual([worker]);
  const next = reconnect(loss);
  expect(await next.observe()).toMatchObject({ ok: true, value: { kind: "wait", worker } });
  expect(next.current.calls).toBeEmpty();
  expect(loss.frames).toHaveLength(1);
  expect(loss.f.calls.filter(call => call.method === "thread/start")).toHaveLength(1);
  expect(f.current.native.calls.some(call => call.method === "thread/resume")).toBeFalse();
});

test.each(["refused", "silent", "duplicate"] as const)("%s transport witness cannot establish ownership", async mode => {
  const loss = await lost(mode);
  const f = reconnect(loss);
  expect(await f.observe()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.current.native.calls).toBeEmpty();
  expect(loss.rows()).toEqual([loss.partial]);
});

test.each(["qualification", "sent", "worker", "controller", "coverage", "later", "input", "peer", "replaced"])(
  "%s gap holds the original partial row", async drift => {
    const loss = await lost();
    const { current, host, observe } = reconnect(loss);
    if (drift === "qualification" || drift === "sent") unlinkSync(loss.marker + "." + drift);
    if (drift === "worker") writeFileSync(loss.marker + ".worker", "old receipt");
    if (drift === "controller") current.state.active = false;
    if (drift === "coverage") registry.state.complete = false;
    if (drift === "later") current.native.state.later = true;
    if (drift === "input") current.native.state.actions = [];
    if (drift === "peer") current.controller.peerBinding = "changed";
    const read = host.observe;
    host.observe = async (call, signal) => {
      const result = await read(call, signal);
      if (drift === "replaced" && call.method === "thread/items/list") {
        const path = loss.marker + ".sent";
        const prior = readFileSync(path);
        unlinkSync(path);
        writeFileSync(path, prior);
      }
      return result;
    };
    expect(await observe()).toMatchObject({ ok: false, capacity: "hold" });
    expect(loss.rows()).toEqual([loss.partial]);
    expect(current.calls).toBeEmpty();
    expect(loss.frames).toHaveLength(1);
  });

test("an owned row without its receipt cannot bootstrap from old dispatch evidence", async () => {
  const loss = await lost();
  expect((await reconnect(loss).observe()).ok).toBeTrue();
  unlinkSync(loss.marker + ".worker");
  expect(await reconnect(loss).observe()).toMatchObject({ ok: false, capacity: "hold" });
  expect(loss.frames).toHaveLength(1);
});

test.each([["waitingOnUserInput", "item/tool/requestUserInput", "input"],
  ["waitingOnApproval", "item/commandExecution/requestApproval", "approval"]] as const)(
  "routes %s through the restarted caller to only the exact pending request", async (flag, method, reason) => {
    const loss = await lost();
    const { host, current, observe } = reconnect(loss);
    current.native.state.flags = [flag];
    const request = { handle: loss.handle, method, id: 0, itemId: "item", connection: "socket1", proposal: "a".repeat(64) };
    Object.assign(host, { liveConnection: () => request.connection, pendingRequests: () => [request] });
    const live = await observe();
    expect(live).toMatchObject({ ok: true, value: { kind: "attention", reason, route: request, capacity: "hold" } });
    const otherMethod = reason === "input" ? "item/fileChange/requestApproval" : "item/tool/requestUserInput";
    for (const pending of [[], [request, request], [{ ...request, handle: { ...loss.handle, turn: "later" } }],
      [{ ...request, handle: { ...loss.handle, session: { source: LOCAL_CODEX, id: "other" } } }],
      [{ ...request, method: otherMethod }], [{ ...request, method: "unknown" }], [{ ...request, itemId: "" }],
      [{ ...request, handle: { ...loss.handle, reservation: { ...loss.handle.reservation, generation: "other" } } }]]) {
      host.pendingRequests = () => pending;
      expect(await observe()).not.toHaveProperty("value.route");
    }
    for (const replacement of [[], [{ ...request, id: 1 }], [{ ...request, connection: "socket2" }],
      [{ ...request, proposal: "b".repeat(64) }]]) {
      let reads = 0;
      host.pendingRequests = () => ++reads === 1 ? [request] : replacement;
      expect(await observe()).not.toHaveProperty("value.route");
      expect(reads).toBeGreaterThanOrEqual(2);
    }
    Object.assign(host, { liveConnection: () => undefined, pendingRequests: () => [request] });
    expect(live.ok && live.value.route).toBeUndefined();
    expect(await observe()).not.toHaveProperty("value.route");
    host.liveConnection = () => request.connection;
    current.native.state.later = true;
    expect(await observe()).not.toHaveProperty("value.route");
    expect(loss.rows()).toEqual([{ state: "superseded", handle: loss.handle }]);
    expect(current.calls).toBeEmpty();
    expect(loss.frames).toHaveLength(1);
  });

test.each(["sent", "qualification"])("an owned scoped restart still requires the original %s", async part => {
  const loss = await lost();
  expect((await reconnect(loss).observe()).ok).toBeTrue();
  unlinkSync(loss.marker + "." + part);
  const f = reconnect(loss);
  expect(await f.observe()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.current.native.calls).toBeEmpty();
  expect(loss.frames).toHaveLength(1);
});

test("legacy intent and accepted bytes recover once and remain readable on owned restart", async () => {
  const loss = await lost();
  const file = loss.marker + ".qualification";
  const { binding, qualification } = JSON.parse(readFileSync(file, "utf8"));
  const original = JSON.stringify({ binding, qualification: { binding: qualification.binding,
    inheritedSettings: true, independentReadOnly: true, availableReviewers: 3 } });
  writeFileSync(file, original);
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([original, writerInstance(file)]), "hex");
  writeFileSync(loss.marker + ".sent", JSON.stringify({ key, frame: loss.frames[0] }));
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await reconnect(loss).observe()).toMatchObject({ value: { worker: { state: "owned", handle: loss.handle } } });
    expect(readFileSync(file, "utf8")).toBe(original);
  }
  expect(loss.frames).toHaveLength(1);
});
