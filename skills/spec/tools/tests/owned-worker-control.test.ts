import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { ownedCases, replace, yielded } from "./owned-worker-fixture";

const confirmed = ownedCases();

test("the scoped pass interrupts only its recorded turn once", async () => {
  const f = await confirmed();
  expect(await f.follow("interrupt")).toMatchObject({ value: { capacity: "hold" } });
  await f.follow("interrupt");
  expect(f.interrupts).toEqual([{ method: "turn/interrupt", threadId: f.handle.session.id, turnId: f.handle.turn }]);
  expect(f.saved()).toMatchObject({ state: "stopping", handle: f.handle });
});

test("identical bytes in a replaced send record cannot authorize interruption", async () => {
  const f = await confirmed();
  replace(f.marker + ".sent");
  await f.follow("interrupt");
  expect(f.interrupts).toEqual([]);
  expect(f.saved()).toEqual({ state: "owned", handle: f.handle });
});

test("interrupt acknowledgement alone cannot clear a yielded tree", async () => {
  const f = await confirmed();
  const job = yielded(f);
  const result = await f.follow("interrupt");
  expect(job.effects).toEqual([
    { method: "turn/interrupt", threadId: f.handle.session.id, turnId: f.handle.turn },
    { method: "thread/backgroundTerminals/terminate", threadId: f.handle.session.id, processId: job.terminal.processId },
  ]);
  expect(result).toMatchObject({ termination: "acknowledged", value: { capacity: "hold", reason: "interrupted" },
    turn: { children: { foreground: "clear", yielded: "clear", descendants: "clear" } } });
  expect(f.saved()?.state).toBe("stopping");
  await f.follow("interrupt");
  expect(job.effects).toHaveLength(2);
});

test.each(["later", "input", "worker", "qualification", "unloaded"])("%s evidence blocks scoped control", async fault => {
  const f = await confirmed();
  if (fault === "later") f.native.state.later = true;
  if (fault === "input") f.user.content[0].text += " more work";
  if (fault === "qualification" || fault === "worker") replace(f.marker + "." + fault);
  if (fault === "unloaded") f.native.state.loaded = false;
  f.native.calls.length = 0;
  await f.follow("interrupt");
  if (fault === "later") {
    f.native.state.later = false;
    await f.follow("interrupt");
  }
  expect(f.saved()?.state).toBe(fault === "later" ? "superseded" : "owned");
  expect(f.interrupts).toEqual([]);
  expect(f.native.calls.some(call => call.method === "thread/resume")).toBeFalse();
});

test.each(["sent", "pending", "replacement", "human"])("final interrupt observation refuses %s drift", async fault => {
  const f = await confirmed();
  const read = f.native.ports.request;
  let checks = 0;
  f.native.ports.request = (call, signal) => {
    if (call.method === "thread/turns/list" && call.limit === 1 && f.saved()?.state === "stopping" && ++checks === 2) {
      if (fault === "replacement") replace(f.file);
      if (fault === "sent") replace(f.marker + ".sent");
      if (fault === "pending") writeFileSync(f.file, readFileSync(f.file, "utf8").replace('"first"', '"changed"'));
      if (fault === "human") f.native.state.later = true;
    }
    return read(call, signal);
  };
  await f.follow("interrupt");
  expect(checks).toBeGreaterThanOrEqual(2);
  expect(f.interrupts).toBeEmpty();
  expect(f.saved()?.state).toBe(fault === "human" ? "superseded" : "stopping");
});

test.each(["interrupt", "termination", "terminal", "descendant", "foreground"])("retains uncertain %s", async fault => {
  const f = await confirmed();
  const job = yielded(f);
  const stop = f.transport.interrupt;
  const terminate = f.transport.terminate!;
  if (fault === "interrupt") f.transport.interrupt = async (...args) => {
    await stop(...args);
    return { ok: false, reason: "ack lost" };
  };
  f.transport.terminate = async (...args) => {
    const reply = await terminate(...args);
    if (fault === "termination") throw Error("reply lost");
    if (fault === "terminal") job.terminals.push(job.terminal);
    if (fault === "descendant") job.listing.stdout += job.rows[2];
    if (fault === "foreground") job.listing.stdout += job.rows[0];
    return reply;
  };
  const result = await f.follow("interrupt");
  if (fault === "interrupt" || fault === "termination") {
    expect(result).toMatchObject({ value: { capacity: "hold", worker: { state: "control-outcome-unknown" } } });
  } else {
    const key = fault === "terminal" ? "yielded" : fault === "foreground" ? "foreground" : "descendants";
    expect(result).toMatchObject({ termination: "acknowledged", value: { capacity: "hold", reason: "process cleanup unverified" },
      turn: { children: { [key]: "present" } } });
  }
  await f.follow("interrupt");
  expect(job.effects).toHaveLength(fault === "interrupt" ? 1 : 2);
  expect(f.saved()).toBeDefined();
});

test.each(["foreign", "extra", "late user", "partial", "changed intent", "OS PID"])(
  "no yielded control with %s evidence", async fault => {
    const f = await confirmed();
    const job = yielded(f);
    if (fault === "foreign") job.terminal.processId = "other";
    if (fault === "extra") job.terminals.push({ processId: "other" });
    if (fault === "partial") job.listing.stdout = job.parent + job.rows.slice(0, 2).join("");
    if (fault === "OS PID") Object.assign(job.terminal, { osPid: job.trial.markers[0]!.pid });
    const read = f.native.ports.request;
    f.native.ports.request = (call, signal) => {
      if (call.method === "thread/backgroundTerminals/list") {
        if (fault === "late user") f.native.state.later = true;
        if (fault === "changed intent") writeFileSync(f.file, readFileSync(f.file, "utf8").replace('"first"', '"other"'));
      }
      return read(call, signal);
    };
    await f.follow("interrupt");
    expect(job.effects).toHaveLength(1);
    expect(f.saved()?.state).toBe(fault === "late user" ? "superseded" : "stopping");
  });
