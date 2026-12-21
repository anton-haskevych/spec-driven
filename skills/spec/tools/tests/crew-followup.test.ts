import { digest } from "../crew/wait-state";
import { capacityLock } from "../crew/capacity-lock";
import { enrolled } from "./machine-fixture";
import { agent } from "./crew-tick-fast";
import { admitBackground } from "../crew/background-admission";
import { withCrewHost } from "../runtime/crew-host";
import { acquireClaimLock } from "../claims/atomic-file";
import { controllerToken } from "../crew/run-state";
import { assignedWorker } from "./crew-native-fixture";
import { bootstrapPin } from "../crew/worker-ownership";
import { assignmentDigest } from "../runtime/codex/worker-start-native";
import { assignmentTurns } from "../runtime/codex/ordinary-history";
import { deliverWorkerMessage } from "../runtime/codex/worker-message";
import { reconcileMessage } from "../runtime/codex/worker-message-receipt";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { mkdirSync, unlinkSync } from "node:fs";
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { transferOwner, withState } from "../crew/run-state";
import { messageFile } from "../crew/worker-followup";
import { messageFixture } from "./crew-message-fixture";
import { createTree } from "./tree";

const clean: (() => void)[] = [];
afterEach(() => { for (const cleanup of clean.splice(0)) cleanup(); });
function fixture() {
  const tree = createTree();
  clean.push(tree.cleanup);
  return messageFixture(tree.root);
}

function transfer(text: string) {
  return transferOwner(transferOwner(text, "codex-other", "mac")!, "codex-controller", "mac")!;
}

test.each([transfer, (text: string) => withState(text, "stood-down")])("a displaced request stops before steering", async change => {
  const f = fixture();
  f.state.change = () => writeFileSync(f.path, change(readFileSync(f.path, "utf8")));
  await expect(f.send()).rejects.toThrow(/overseer|controller/);
  expect(existsSync(f.frames)).toBeFalse();
});

test("simultaneous controllers at one boundary cannot send twice after a lost reply or transfer", async () => {
  const f = fixture();
  const original = readFileSync(f.saved, "utf8");
  const responses = await Promise.allSettled([f.send(), f.send()]);
  expect(responses.every(r => r.status === "rejected")).toBeTrue();
  expect(f.messages()).toHaveLength(1);
  const receipt = messageFile(f.handle);
  const pending = readFileSync(receipt, "utf8");
  expect(pending).not.toContain("Keep this correction private");
  writeFileSync(f.path, transfer(readFileSync(f.path, "utf8")));
  await expect(f.send("different")).rejects.toThrow(/unconfirmed|pending/);
  expect(f.messages()).toHaveLength(1);
  expect(readFileSync(f.saved, "utf8")).toBe(original);
  expect(readFileSync(receipt, "utf8")).toBe(pending);
});

test("a late acknowledgement never overrides reconciliation or the next attempt", async () => {
  const f = fixture();
  const reply = Promise.withResolvers<{ ok: true; value: { turnId: string } }>();
  const sent = Promise.withResolvers<void>();
  f.state.send = () => { sent.resolve(); return reply.promise; };
  const first = f.send();
  await sent.promise;
  const content = f.messages()[0];
  f.items.push({ type: "userMessage", id: "new", content });
  await f.host.refresh("roster");
  const jobs = f.host.agents();
  expect(jobs.ok && jobs.value[0]?.state).toBe("working");
  f.state.send = async () => ({ ok: false, reason: "lost" });
  await expect(f.send("another")).rejects.toThrow("unconfirmed");
  const file = messageFile(f.handle);
  const next = readFileSync(file, "utf8");
  reply.resolve({ ok: true, value: { turnId: "original" } });
  await first;
  expect(readFileSync(file, "utf8")).toBe(next);
  expect(f.messages()).toHaveLength(2);
});

test("old identical input, an interrupted page and competing input cannot settle a steer", async () => {
  const f = fixture();
  const content = [{ type: "text", text: "Your crew overseer sent this message within the existing assignment and approvals.\nrepeat" }];
  f.items.push({ type: "userMessage", id: "old", content });
  await expect(f.send("repeat")).rejects.toThrow("unconfirmed");
  const status = async () => {
    await f.host.refresh("roster");
    const jobs = f.host.agents();
    return jobs.ok && jobs.value[0]?.state;
  };
  expect(await status()).toBe("blocked");
  f.items.push({ type: "userMessage", id: "next", content });
  f.state.incomplete = true;
  expect(await status()).toBe("blocked");
  f.state.incomplete = false;
  f.items.push({ type: "userMessage", id: "competing", content });
  expect(await status()).toBe("blocked");
  f.items.pop();
  expect(await status()).toBe("working");
  expect(f.messages()).toHaveLength(1);
});

test("a claim change between observation and send prevents delivery", async () => {
  const f = fixture();
  const dir = join(f.cwd, ".git/spec-board/claims");
  mkdirSync(dir);
  f.state.change = () => writeFileSync(join(dir, "alpha#1.json"), "{}");
  await expect(f.send()).rejects.toThrow("claim changed");
  expect(existsSync(f.frames)).toBeFalse();
});

test.each(["current", "legacy held", "legacy removed"])("resume charges once through readback (%s)", async scenario => {
  const f = fixture();
  const worker = await assignedWorker();
  const handle = worker.original;
  Object.assign(handle.reservation, { repository: f.handle.reservation.repository, run: "run.md",
    generation: f.handle.reservation.generation });
  handle.reservation.checkout!.bootstrap = bootstrapPin(handle.reservation, handle.session, assignmentDigest(JSON.parse(worker.input())));
  const directory = join(f.cwd, "machine");
  mkdirSync(directory, { recursive: true });
  writeFileSync(f.saved, JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
  enrolled(directory, [handle.reservation.repository]);
  const jobs = Array.from({ length: 6 }, (_, i) => agent("busy" + i, "working", "elsewhere execute " + (i + 1)));
  f.deps.agents = () => ({ ok: true, value: jobs });
  const entry = join(directory, "crew-capacity");
  let input: unknown;
  let starts = 0;
  const rpc: typeof worker.rpc = { close() {}, async request(method, params) {
    if (method === "thread/resume") {
      worker.history.unloaded = false;
      return { ok: true, value: {} };
    }
    if (method !== "turn/start") return worker.rpc.request(method, params);
    starts++;
    input = params.input;
    return { ok: false, reason: "disconnected" };
  } };
  const authority = { runner: f.deps.runner, controller: controllerToken(f.store.read()!),
    execution: { directory, store: f.store, deps: f.deps } };
  const send = () => dispatchLegacy(f.cwd, ["crew", "message"], f.deps.runner, () =>
    deliverWorkerMessage(rpc, handle, "continue", true, () => {}, undefined, authority));
  await expect(send()).rejects.toThrow("capacity");
  expect(starts).toBe(0);
  expect(existsSync(messageFile(handle))).toBeFalse();
  jobs.splice(4);
  await expect(send()).rejects.toThrow("unconfirmed");
  const start = (id: string) => withCrewHost(f.host, () => admitBackground(f.store, f.deps, f.store.read()!,
    { kind: "execute", spec: "beta", id }));
  expect((await start("1")).ok).toBeTrue();
  expect((await start("2")).ok).toBeFalse();
  const observe = async () => reconcileMessage(rpc, handle, await assignmentTurns(rpc, handle), () => true, directory);
  await expect(observe()).rejects.toThrow("unconfirmed");
  expect(await worker.host.stopped!([handle])).toEqual([]);
  expect(acquireClaimLock(entry)).toBeUndefined();
  worker.followups.push({ id: "new", status: "inProgress" });
  await expect(observe()).rejects.toThrow("unconfirmed");
  await expect(send()).rejects.toThrow("unconfirmed");
  worker.followups[0]!.input = { id: "continued", type: "userMessage", content: input };
  const receipt = readFileSync(messageFile(handle), "utf8");
  worker.host.recovery = () => true;
  expect(await worker.host.observeForWait!(["codex-worker"])).toMatchObject({ value: [{ identityUnverified: true }] });
  expect(readFileSync(messageFile(handle), "utf8")).toBe(receipt);
  expect(acquireClaimLock(entry)).toBeUndefined();
  if (scenario !== "current") {
    const { attempt } = JSON.parse(receipt);
    delete attempt.fifo;
    writeFileSync(messageFile(handle), JSON.stringify({ attempt, checksum: digest(attempt) }));
    const token = "resume-" + digest([attempt.owner, attempt.sender.nonce]);
    if (scenario === "legacy held") writeFileSync(entry + ".lock", token);
    else unlinkSync(entry + ".lock");
  }
  await observe();
  await observe();
  const lock = capacityLock(directory);
  expect(lock?.current()).toBeTrue();
  lock?.release();
  expect(starts).toBe(1);
  expect(acquireClaimLock(entry)).toBeUndefined();
});
