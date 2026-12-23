import { codexAnswer } from "./crew-native-fixture";
import { withScheduledHost } from "../runtime/codex/scheduled-crew";
import { issueGrant, storedGrant } from "../crew/run-authority";
import { digest } from "../crew/wait-state";
import { capacityLock } from "../crew/capacity-lock";
import { agent } from "./crew-tick-fast";
import { admitBackground } from "../crew/background-admission";
import { withSessionHost } from "../runtime/crew-host";
import { acquireClaimLock } from "../claims/atomic-file";
import { controllerToken } from "../crew/run-state";
import { writeReleased } from "../crew/launch-released";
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
import { messageFixture, resumeFixture } from "./crew-message-fixture";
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

test.each([transfer, (text: string) => withState(text, "stood-down"),
  (text: string) => text.replace("state: running", "state: running\nscheduling-revision: resumed")])("a displaced request stops before steering", async change => {
  const f = fixture();
  f.state.change = () => writeFileSync(f.path, change(readFileSync(f.path, "utf8")));
  await expect(f.send()).rejects.toThrow(/overseer|controller/);
  expect(existsSync(f.frames)).toBeFalse();
  expect(existsSync(messageFile(f.handle))).toBeFalse();
});

test("a worker whose launch was closed is not resumed, with or without its row", async () => {
  const f = fixture();
  const { launchKey, target, run, cwd, source, repository } = f.handle.reservation;
  writeReleased(repository, { schemaVersion: 1, launchKey, target, run, cwd, source, session: f.handle.session.id, at: "2026-12-21T14:10:00-08:00" });
  await expect(f.send("continue", true)).rejects.toThrow("Start a new worker");
  unlinkSync(f.saved);
  await expect(f.send("continue", true)).rejects.toThrow("Start a new worker");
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
  const tree = createTree();
  clean.push(tree.cleanup);
  const { f, worker, handle, directory } = await resumeFixture(tree.root);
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
    deliverWorkerMessage(rpc, handle, "continue", true, () => {}, undefined, authority), { refusal: "none" });
  await expect(send()).rejects.toThrow("capacity");
  expect(starts).toBe(0);
  expect(existsSync(messageFile(handle))).toBeFalse();
  jobs.splice(4);
  await expect(send()).rejects.toThrow("unconfirmed");
  const start = (id: string) => withSessionHost(f.host, () => admitBackground(f.store, f.deps, f.store.read()!,
    { kind: "execute", spec: "beta", id }));
  expect((await start("1")).ok).toBeTrue();
  expect((await start("2")).ok).toBeFalse();
  const observe = async () => reconcileMessage(rpc, handle, await assignmentTurns(rpc, handle), () => true, directory);
  await expect(observe()).rejects.toThrow("unconfirmed");
  expect(await codexAnswer(worker.host, handle)).toBe("? Delivery unconfirmed. Preserve this worker.");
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
    if (scenario === "legacy held") {
      writeFileSync(entry + ".lock", "resume-foreign");
      await expect(observe()).rejects.toThrow("capacity ownership");
      expect(readFileSync(entry + ".lock", "utf8")).toBe("resume-foreign");
      expect(JSON.parse(readFileSync(messageFile(handle), "utf8")).attempt).toEqual(attempt);
      writeFileSync(entry + ".lock", token);
    } else unlinkSync(entry + ".lock");
  }
  await observe();
  await observe();
  const lock = capacityLock(directory);
  expect(lock?.current()).toBeTrue();
  lock?.release();
  expect(starts).toBe(1);
  expect(acquireClaimLock(entry)).toBeUndefined();
});

test.each(["prepared", "dispatch", "ack"])("process loss at resume %s preserves exactly one send", async at => {
  const tree = createTree();
  clean.push(tree.cleanup);
  const { f, worker, handle, directory, send } = await resumeFixture(tree.root);
  const child = Bun.spawnSync([process.execPath, "-e", `
    import { mock } from "bun:test";
    const path = "${import.meta.dir}/../claims/atomic-file.ts";
    const original = { ...await import(path) };
    if (process.argv[2] === "prepared") mock.module(path, () => ({ ...original, changeIfUnchanged(file, before, next) {
      const done = original.changeIfUnchanged(file, before, next);
      if (done && file.endsWith(".message")) process.exit(42);
      return done;
    }}));
    const {resumeFixture} = await import("${import.meta.dir}/crew-message-fixture");
    const fixture = await resumeFixture(process.argv[1]);
    await fixture.send(process.argv[2]);
    process.exit(42);`, f.cwd, at]);
  expect(child.exitCode, child.stderr.toString()).toBe(42);
  const observe = async () => reconcileMessage(worker.rpc, handle, await assignmentTurns(worker.rpc, handle), () => true, directory);
  if (at === "prepared") {
    expect(existsSync(f.frames)).toBeFalse();
    await observe();
  } else {
    await expect(observe()).rejects.toThrow("unconfirmed");
  }
  await expect(send()).rejects.toThrow("unconfirmed");
  worker.followups.push({ id: "resumed", status: "inProgress",
    input: { id: "continued", type: "userMessage", content: f.messages()[0] } });
  const pkg = { root: "/new", revision: "sha256:" + "d".repeat(64), version: "next" };
  const binding = { repository: handle.reservation.repository, checkout: f.cwd, machine: "mac", epoch: "one",
    revision: pkg.revision, runtime: "codex" as const, generation: handle.reservation.generation };
  const grant = storedGrant(issueGrant(f.store.read()!, binding))!;
  const refresh = (current: boolean) => withScheduledHost(pkg, grant, "controller", async () => {},
    () => current, async () => ({ ok: true, value: worker.rpc }));
  const receipt = readFileSync(messageFile(handle), "utf8");
  await refresh(false);
  expect(readFileSync(messageFile(handle), "utf8")).toBe(receipt);
  await refresh(true);
  expect(readFileSync(messageFile(handle), "utf8")).toStartWith("observed ");
  await observe();
  expect(f.messages()).toHaveLength(1);
  expect(readFileSync(messageFile(handle), "utf8")).toStartWith("observed ");
});
