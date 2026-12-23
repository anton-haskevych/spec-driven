import { enrolled } from "./machine-fixture";
import { deliverMessage } from "../crew/tell-worker";
import { controllerToken } from "../crew/run-state";
import { expect } from "bun:test";
import { admitBackground } from "../crew/background-admission";
import { existsSync, appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runIdentity } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { newRunFile, withLaunched } from "../crew/run-state";
import { bootstrapPin } from "../crew/worker-ownership";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { withSessionHost } from "../runtime/crew-host";
import { nativeCrew } from "../runtime/codex/native-crew";
import { crewMessage } from "../commands/crew/message";
import { settleMessages } from "../crew/settle-messages";
import { workerDetails } from "./crew-worker-details";
import { assignmentDigest, type WorkerInput } from "../runtime/codex/worker-start-native";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { assignedWorker, codexOn, ok, worker } from "./crew-native-fixture";

export function messageFixture(root: string) {
  const cwd = realpathSync(root);
  const common = join(cwd, ".git");
  const dir = join(common, "spec-board/crew");
  mkdirSync(dir, { recursive: true });
  const handle = worker(join(cwd, "lane"));
  const r = handle.reservation;
  const own = { source: handle.session.source, id: "controller" };
  const deps = fastCrewDeps(cwd, { env: { CODEX_THREAD_ID: own.id },
    machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") } });
  const run = deps.runner.run;
  const stamp = "Fri Dec 18 20:30:01 2026";
  deps.runner.run = (argv, opts) => argv[0] === "ps" ? { code: 0, stderr: "", stdout: process.pid + " 100 1 " + stamp }
    : run(argv, opts);
  const store = runFileStore(cwd, deps.runner);
  if (!store.ok) throw Error(store.reason);
  const path = store.value.path;
  const name = "alpha execute 1";
  const job = "codex-worker";
  const text = withLaunched(newRunFile({ runner: "me", started: "then", overseer: "codex-controller",
    caps: { workers: 2, babysitters: 1 } }), [{ id: job, title: name, at: "then" }]);
  const input: WorkerInput = [{ type: "text", text: [
    "Assigned crew member. Use the ordinary crew section in native-entry.md.", "Request: execute alpha 1",
    "Expected package revision: " + r.revision, "original", "Spec alpha · phase 1 · tree " + r.cwd,
  ].join("\n") }, { type: "skill", name: "spec", path: "/old/skills/spec/SKILL.md" }];
  const frames = join(cwd, "frames");
  const items: Record<string, unknown>[] = [{ id: "original-input", type: "userMessage", content: input }];
  const state = { change() {}, exit: false, incomplete: false, send: async (): ReturnType<ProbeRpc["request"]> => ({ ok: false, reason: "lost" }) };
  const page = (...data: unknown[]) => ok({ data, nextCursor: null });
  const rpc: ProbeRpc = { close() {}, async request(method, params, accepted) {
    if (method === "thread/read") {
      const controller = params.threadId === own.id;
      const thread = nativeThread(controller ? own.id : "worker", controller ? cwd : r.cwd).thread;
      return ok({ thread: { ...thread, name, status: { type: "active", activeFlags: [] } } });
    }
    if (method === "thread/turns/list") return page({ id: "original", status: "inProgress" });
    if (method === "thread/items/list") {
      state.change();
      const rows = items.map(item => ({ turnId: "original", item }));
      if (params.limit === 1) return page(rows[0]);
      if (state.incomplete) return ok({ data: rows, nextCursor: "again" });
      return page(...(params.sortDirection === "desc" ? rows.reverse() : rows));
    }
    if (method !== "turn/steer") throw Error(method);
    appendFileSync(frames, JSON.stringify(params.input) + "\n");
    if (state.exit) process.exit(0);
    accepted?.("submitted");
    return state.send();
  } };
  const saved = join(dir, "reservations.json");
  const host = nativeCrew({ own, cwd, revision: "sha256:" + "b".repeat(64), rpc });
  deps.hosts.codex = codexOn(rpc);
  Object.assign(r, { repository: common, run: "run.md", generation: withSessionHost(host, () => runIdentity(store.value, text, "mac")!.generation) });
  r.checkout = { head: "c".repeat(40), branch: "feat/alpha", hold: false };
  r.checkout.bootstrap = bootstrapPin(r, handle.session, assignmentDigest(input));
  if (!store.value.read()) {
    store.value.write(text);
    writeFileSync(saved, JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
  }
  const messages = () => readFileSync(frames, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const send = async (body = "Keep this correction private", resume = false) => {
    await host.refresh("caller");
    const args = [job, body, ...(resume ? ["--resume"] : [])];
    return withSessionHost(host, () => dispatchLegacy(cwd, ["crew", "message", ...args], deps.runner,
      () => crewMessage(runFileStore(cwd, deps.runner), args, deps, { root: "/plugin", revision: host.revision }), { refusal: "none" }));
  };
  // What a tick knows about the worker after it looked for the message.
  const observe = async () => withSessionHost(host, async () => {
    await settleMessages(deps, store.value, store.value.read()!);
    return workerDetails(deps, common);
  });
  return { handle, cwd, deps, saved, path, messages, frames, state, send, observe, items, host, store: store.value };
}

export async function interruptMessage(root: string) {
  const dir = join(root, "follow-up");
  mkdirSync(dir);
  const fixture = messageFixture(dir);
  fixture.state.exit = true;
  await fixture.send();
  throw Error("Expected an interruption during submission");
}

export async function verifyInterruptedMessage(root: string) {
  const f = messageFixture(join(root, "follow-up"));
  expect(f.messages()).toHaveLength(1);
  await expect(f.send()).rejects.toThrow("unconfirmed");
  f.items.push({ type: "userMessage", id: "after-exit", content: f.messages()[0] });
  expect(await f.observe()).toBe("running");
  const reserve = () => admitBackground(f.store, f.deps, f.store.read()!, { kind: "execute", spec: "beta", id: "1" });
  const result = await withSessionHost(f.host, () => dispatchLegacy(f.cwd, ["crew", "tick"], f.deps.runner,
    async () => JSON.stringify(await reserve()), { refusal: "none" }));
  expect(JSON.parse(result)).toMatchObject({ ok: true });
  expect(f.messages()).toHaveLength(1);
}

export async function resumeFixture(root: string) {
  const f = messageFixture(root);
  const worker = await assignedWorker();
  const handle = worker.original;
  Object.assign(handle.reservation, { repository: f.handle.reservation.repository, run: "run.md",
    generation: f.handle.reservation.generation });
  handle.reservation.checkout!.bootstrap = bootstrapPin(handle.reservation, handle.session, assignmentDigest(JSON.parse(worker.input())));
  const directory = join(f.cwd, "machine");
  mkdirSync(directory, { recursive: true });
  if (!existsSync(join(directory, "crew-members.json"))) {
    writeFileSync(f.saved, JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
    enrolled(directory, [handle.reservation.repository]);
  }
  const send = (at?: string) => {
    worker.history.unloaded = false;
    const rpc: ProbeRpc = { close() {}, async request(method, params, submitted) {
      if (method !== "turn/start") return worker.rpc.request(method, params);
      appendFileSync(f.frames, JSON.stringify(params.input) + "\n");
      if (at === "dispatch") process.exit(42);
      submitted?.("submitted");
      return at ? ok({ turn: { id: "resumed" } }) : { ok: false, reason: "lost reply" };
    } };
    f.deps.hosts.codex = codexOn(rpc);
    return dispatchLegacy(f.cwd, ["crew", "message"], f.deps.runner, () =>
      deliverMessage(f.deps, { store: f.store, handle, controller: controllerToken(f.store.read()!), message: { text: "continue", resume: true }, check: () => {} }), { refusal: "none" });
  };
  return { f, worker, handle, directory, send };
}
