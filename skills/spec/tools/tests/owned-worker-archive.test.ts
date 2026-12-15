import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import type { WorkerControlPort } from "./support/crew/worker-control";
import { ownedCases, replace } from "./owned-worker-fixture";
import { processFixture } from "./worker-process-fixture";

const confirmed = ownedCases();

async function completed(reply = "ok") {
  const f = await confirmed();
  const job = processFixture(f.handle);
  f.transport.processReceipt = job.capture();
  job.listing.stdout = job.parent;
  f.native.state.actions.unshift(job.item);
  f.native.state.status = "completed";
  f.sample.checkouts[0]!.assignment.head = f.head;
  f.sample.inputs.worktrees[0]!.head = f.head;
  const archives: Parameters<WorkerControlPort["control"]>[0][] = [];
  const intents: ReturnType<typeof f.saved>[] = [];
  f.transport.cleanup = {
    handoff: async () => ({ ok: true, value: { handle: f.handle, head: f.head } }),
    async archive(request) {
      archives.push(structuredClone(request));
      intents.push(f.saved());
      if (reply === "lost") return { ok: false, reason: "lost" };
      if (reply === "wrong id") request.id = "another";
      if (reply === "wrong turn") request.handle.turn = "another";
      return { ok: true, value: { ...request, outcome: "acknowledged" } };
    },
  };
  function checkArchive() {
    expect(archives).toEqual([{ action: "archive", id: expect.any(String), handle: f.handle }]);
    expect(intents).toEqual([{ state: "archive-pending", handle: f.handle,
      pending: { action: "archive", id: archives[0]!.id } }]);
  }
  return { ...f, job, archives, checkArchive };
}

type Completed = Awaited<ReturnType<typeof completed>>;

async function disconnected(f: Completed) {
  const board = f.world.board;
  f.world.board = async () => f.archives.length ? { ok: false, reason: "disconnected" } : board();
  expect((await f.follow("archive")).ok).toBeFalse();
  f.world.board = board;
  f.checkArchive();
  expect(f.saved()).toMatchObject({ state: "archive-pending", handle: f.handle });
}

test.each(["ok", "lost", "later", "changed send", "survivor", "yielded"])("archive readback with %s", async fault => {
  const f = await completed(fault);
  const { archives, job } = f;
  let checks = 0;
  const read = f.native.ports.request;
  f.native.ports.request = (call, signal) => {
    if (archives.length && call.method === "thread/backgroundTerminals/list" && ++checks === 2) {
      if (fault === "changed send") replace(f.marker + ".sent");
      if (fault === "later") f.native.state.later = true;
      if (fault === "survivor") job.listing.stdout += job.rows[2];
      if (fault === "yielded") return Promise.resolve({ ok: true, value: { data: [{ processId: "job" }], nextCursor: null } });
    }
    return read(call, signal);
  };
  const result = await f.follow("archive");
  f.checkArchive();
  if (fault === "ok") {
    expect(result).toMatchObject({ value: { kind: "closed", capacity: "release" } });
    expect(f.saved()).toBeUndefined();
  } else {
    if (fault !== "lost") expect(checks).toBe(2);
    expect(result).not.toMatchObject({ value: { capacity: "release" } });
    expect(f.saved()).toBeDefined();
  }
});

test.each(["ok", "state", "pending", "worker", "sent", "qualification", "altered start", "wrong id", "wrong turn"])(
  "scoped archive recovery with %s evidence sends once", async fault => {
    const f = await completed(fault);
    await disconnected(f);
    if (fault === "state") {
      const text = readFileSync(f.file, "utf8");
      writeFileSync(f.file, text.replace("archive-pending", "control-outcome-unknown"));
    }
    if (fault === "altered start") writeFileSync(f.marker + ".worker", JSON.stringify({ schema: 2, binding: "changed" }));
    if (fault === "pending") replace(f.file);
    if (["worker", "sent", "qualification"].includes(fault)) replace(f.marker + "." + fault);
    const saved = f.saved();
    if (saved?.state !== "archive-pending" && saved?.state !== "control-outcome-unknown") throw Error("missing intent");
    expect(saved.state).toBe(fault === "state" ? "control-outcome-unknown" : "archive-pending");
    const result = await f.follow("observe");
    if (fault === "ok") {
      expect(result).toMatchObject({ value: { kind: "closed", capacity: "release" } });
      expect(f.saved()).toBeUndefined();
    } else {
      expect(result).not.toMatchObject({ value: { capacity: "release" } });
      await f.follow("archive");
      expect(f.saved()).toEqual(fault.startsWith("wrong") ? { ...saved, state: "control-outcome-unknown" } : saved);
    }
    f.checkArchive();
  });

for (const stage of ["archive", "recovery"]) {
  test.each(["later", "descendant", "yielded", "sent", "pending", "report", "absent probe", "run", "missing run"])(
    stage + " retains the slot on %s drift during the last refresh", async fault => {
      const f = await completed();
      if (stage === "recovery") await disconnected(f);
      const board = f.world.board;
      const read = f.native.ports.request;
      let scans = 0;
      let armed = false;
      let injected = false;
      f.world.board = async () => {
        if (scans === 2 && !armed) {
          armed = true;
          if (fault === "later") f.native.state.later = true;
          if (fault === "report") f.native.state.report = "Updated summary\n" + f.native.state.report;
          if (fault === "absent probe") f.job.absent.code = 0;
          if (fault === "descendant") f.job.listing.stdout += f.job.rows[2];
        }
        return board();
      };
      f.native.ports.request = (call, signal) => {
        if (f.archives.length && call.method === "thread/backgroundTerminals/list") {
          scans++;
          if (armed) {
            injected = true;
            if (fault === "run") replace(f.runFile);
            if (fault === "missing run") f.world.run = () => undefined;
            if (fault === "pending") replace(f.file);
            if (fault === "sent") replace(f.marker + ".sent");
            if (fault === "yielded") return Promise.resolve({ ok: true, value: { data: [{ processId: "later" }], nextCursor: null } });
          }
        }
        return read(call, signal);
      };
      const result = await f.follow(stage === "archive" ? "archive" : "observe");
      expect(armed).toBeTrue();
      expect(result).not.toMatchObject({ value: { capacity: "release" } });
      if (fault === "later") {
        f.native.state.later = false;
        await f.follow("observe");
        expect(f.saved()).toMatchObject({ state: "superseded", handle: f.handle });
      } else {
        expect(injected).toBeTrue();
        expect(f.saved()).toMatchObject({ state: "archive-pending", handle: f.handle });
      }
      f.checkArchive();
    });
}
