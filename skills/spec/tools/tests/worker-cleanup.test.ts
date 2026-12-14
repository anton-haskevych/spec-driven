import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupPass } from "./fixtures/codex-lifecycle/worker-pass";
import { createTree, type Tree } from "./tree";
import { cleanupFixture } from "./worker-cleanup-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-cleanup-"); });
afterEach(() => tree.cleanup());

test.each(["foreground", "yielded"] as const)("one fixed %s process tree exits, only cleanup is verified", async mode => {
  const f = cleanupFixture(tree, mode);
  await f.approve();
  expect(f.transport.opens).toBe(0);
  const result = await f.reply();
  expect(result).toMatchObject({ ok: true, value: { kind: "cleanup-observed", capacity: "hold", mode,
    turn: { activity: "completed", actionCount: 1, children: { foreground: "clear", yielded: "clear", descendants: "clear" } } } });
  const worker = f.saved();
  if (worker?.state !== "owned") throw Error("expected retained worker");
  const turns = f.calls.filter(c => c.method === "turn/start");
  expect(turns).toHaveLength(1);
  const { input } = turns[0]!;
  expect(input[0].text.split("\n")[1]).toBe([process.execPath, f.script, worker.handle.reservation.launchKey].join(" "));
  expect(input[0].text).toContain("yield_time_ms " + (mode === "foreground" ? 10000 : 100) + ".");
  expect(f.processes().runner.calls.filter(argv => argv[1] === "-o")).toHaveLength(2);
  expect(f.archives()).toBeEmpty();
  expect(f.interrupts).toBeEmpty();
  expect(existsSync(join(tree.root, "worker-receipt.json"))).toBeFalse();
  expect((await f.reply()).ok).toBeFalse();
  expect(f.transport.opens).toBe(1);
  expect(f.transport.closes).toBe(1);
});

test.each(["receipt grant", "receipt answer", "other mode", "other request", "changed question", "another caller",
  "daemon", "package", "script", "replacement", "stale markers", "supervisor", "same turn"])(
  "cleanup rejects %s before reserving", async fault => {
    const f = cleanupFixture(tree, "foreground");
    if (fault === "receipt grant") {
      f.state.request = "private worker receipt alpha 1";
      const result = await f.ask();
      if (!result.ok || result.value.kind !== "question") throw Error("missing receipt question");
      f.state.question = result.value.question;
      f.controller.selectionId = "approval";
      f.state.request = "private worker cleanup foreground alpha 1";
      f.state.answer = "Yes, run one foreground cleanup fixture";
    } else await f.approve();
    if (fault === "receipt answer") f.state.answer = "Yes, start one receipt-only worker";
    if (fault === "other request") f.state.request += " and run more";
    if (fault === "changed question") f.state.question += " and archive";
    if (fault === "another caller") f.controller.owner.session.id = "other";
    if (fault === "daemon") f.host.daemon.push("changed");
    if (fault === "package") f.controller.installation.version += ".1";
    if (fault === "script") writeFileSync(f.script, "changed");
    if (fault === "replacement") {
      const script = readFileSync(f.script);
      unlinkSync(f.script);
      writeFileSync(f.script, script);
    }
    if (fault === "stale markers") writeFileSync(join(f.seed.root, "origin.git/pid-0.json"), "{}");
    if (fault === "supervisor") f.host.supervisor.pid++;
    if (fault === "same turn") f.controller.selectionId = f.controller.originalTurn;
    if (fault === "other mode") {
      f.state.request = "private worker cleanup yielded alpha 1";
      f.state.answer = "Yes, run one yielded cleanup fixture";
    }
    const result = fault === "other mode" ? await cleanupPass(f.seed, "reply", "yielded", f.host) : await f.reply();
    expect(result).toMatchObject({ ok: false, capacity: "hold" });
    expect(f.transport.opens).toBe(0);
    expect(f.saved()).toBeUndefined();
  });

test.each(["foreign id", "foreign item", "other command", "other cwd", "extra", "missing", "OS PID", "foreground terminal"])(
  "requires the live terminal inventory to match the approved trial despite %s", async fault => {
    const f = cleanupFixture(tree, fault === "foreground terminal" ? "foreground" : "yielded");
    await f.approve();
    f.hooks.terminal = rows => {
      if (fault === "foreign id") rows[0]!.processId = "other";
      if (fault === "foreign item") rows[0]!.itemId = "other";
      if (fault === "other command") rows[0]!.command = "other";
      if (fault === "other cwd") rows[0]!.cwd = "/another";
      if (fault === "extra" || fault === "foreground terminal") rows.push({ processId: "other" });
      if (fault === "missing") rows.length = 0;
      if (fault === "OS PID") rows[0]!.osPid = 123;
    };
    expect(await f.reply()).toMatchObject({ ok: false, capacity: "hold" });
    expect(f.saved()?.state).toBe("owned");
    expect(f.interrupts).toBeEmpty();
    expect(f.archives()).toBeEmpty();
  });

test.each(["injected command", "wrong parent", "wrong key", "lost stream", "live child", "PID reuse", "ambiguous absence",
  "late terminal", "history mismatch", "extra action", "changed input", "continued", "late continuation", "failed turn",
  "approval replaced", "inactive", "changed script"])("cleanup stays unverified after %s", async fault => {
  const f = cleanupFixture(tree, "yielded");
  await f.approve();
  f.hooks.start = (item, sample) => {
    if (fault === "injected command") item.command += " &";
    if (fault === "wrong parent") sample.trial.markers[1]!.ppid++;
    if (fault === "wrong key") sample.trial.markers[0]!.key = crypto.randomUUID();
  };
  f.hooks.end = (item, sample, disconnect) => {
    const { native, state } = f;
    if (fault === "lost stream") disconnect();
    if (fault === "live child") sample.listing.stdout += sample.rows[2];
    if (fault === "PID reuse") sample.listing.stdout += sample.rows[1]!.replace(process.execPath, "/other");
    if (fault === "ambiguous absence") sample.absent.stderr = "not confirmed";
    if (fault === "history mismatch") item.durationMs = 2;
    if (fault === "extra action") native.state.actions.unshift({ id: "more", type: "commandExecution" });
    if (fault === "changed input") f.trial().user.content[0].text += " and more";
    if (fault === "continued") native.state.later = true;
    if (fault === "late continuation") f.trial().state.before = call => {
      if (call.method === "thread/backgroundTerminals/list") native.state.later = true;
    };
    if (fault === "failed turn") native.state.status = "failed";
    if (fault === "late terminal") {
      const rpc = f.trial().host.rpc;
      f.trial().host.rpc = (call, signal) => call.method === "thread/backgroundTerminals/list"
        ? Promise.resolve({ ok: true, value: { data: [{ processId: "53098" }], nextCursor: null } }) : rpc(call, signal);
    }
    if (fault === "approval replaced") {
      const file = join(f.seed.root, "worker-approval.json");
      const text = readFileSync(file);
      unlinkSync(file);
      writeFileSync(file, text);
    }
    if (fault === "inactive") state.active = false;
    if (fault === "changed script") writeFileSync(f.script, "changed");
  };
  expect(await f.reply()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.saved()?.state).toBe("owned");
  expect((await f.reply()).ok).toBeFalse();
  expect(f.transport.opens).toBe(1);
  expect(f.transport.closes).toBe(1);
  expect(f.interrupts).toBeEmpty();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("a deadline during a stalled terminal read closes once and retains the owned turn", async () => {
  const f = cleanupFixture(tree, "yielded");
  const abort = new AbortController();
  f.host.cancel = abort.signal;
  const connect = f.host.connectTrial;
  f.host.connectTrial = async (...args) => {
    const opened = await connect(...args);
    if (!opened.ok) return opened;
    const read = opened.value.read;
    opened.value.read = (call, signal) => {
      if (call.method !== "thread/backgroundTerminals/list") return read(call, signal);
      abort.abort();
      return new Promise(() => {});
    };
    return opened;
  };
  await f.approve();
  expect(await f.reply()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.saved()?.state).toBe("owned");
  expect(f.transport.closes).toBe(1);
  expect(f.interrupts).toBeEmpty();
});

test("cleanup approval cannot be consumed by a receipt or authorize two starts", async () => {
  const f = cleanupFixture(tree, "foreground");
  await f.approve();
  const prompt = f.state.request;
  f.state.request = "private worker receipt alpha 1";
  f.state.answer = "Yes, start one receipt-only worker";
  expect((await f.receiptReply()).ok).toBeFalse();
  f.state.request = prompt;
  f.state.answer = "Yes, run one foreground cleanup fixture";
  const results = await Promise.all([f.reply(), f.reply()]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.transport.closes).toBe(1);
});
