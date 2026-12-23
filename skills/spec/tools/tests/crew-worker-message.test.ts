import { test, expect } from "bun:test";
import { knownWorker } from "../crew/known-worker";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { assignedWorker, codexOn, nativeFixture, ok, worker } from "./crew-native-fixture";

const sender = (rpc: ProbeRpc, handle: WorkerHandle, text: string) => (resume: boolean) =>
  codexOn(rpc).send(knownWorker(handle), { text, resume }, async (_, issue) => void issue());
const refused = (reason: string) => ({ kind: "not-delivered" as const, reason: expect.stringContaining(reason) as string });

test("a held babysitter is resumed in its original thread, once, and only under its own shipping mode", async () => {
  const f = nativeFixture();
  expect(await f.start("babysit", "alpha", "A", "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · PR group A · tree " + f.lane, true))
    .toMatchObject({ kind: "started" });
  const original = worker(f.lane);
  original.reservation.target = { kind: "babysit", spec: "alpha", id: "A" };
  original.reservation.checkout = { branch: "feat/alpha-pr-a", head: "c".repeat(40), hold: true };
  f.complete();
  expect(await f.closes(original)).toBeTrue();
  const sends: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    if (method !== "turn/start") return f.rpc.request(method, params);
    sends.push(String(params.threadId));
    f.followups.unshift({ id: "continued", status: "inProgress" });
    return ok({ turn: { id: "continued" } });
  }};
  const resume = () => sender(rpc, original, "Continue fixes under the hold")(true);
  expect(await resume()).toEqual({ kind: "delivered", turn: "continued" });
  expect(await f.closes(original)).toBeFalse();
  expect(await resume()).toEqual(refused("current turn"));
  f.followups[0]!.status = "completed";
  expect(await f.closes(original)).toBeTrue();
  original.reservation.checkout.hold = false;
  expect(await resume()).toEqual(refused("assignment changed"));
  expect(sends).toEqual(["worker"]);
});

test("messages target the current turn or resume the same idle worker once, preserving other writers", async () => {
  const f = await assignedWorker();
  const writes: string[] = [];
  let conflict = true;
  let lost = false;
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    if (!["thread/resume", "turn/steer", "turn/start"].includes(method)) return f.rpc.request(method, params);
    writes.push(method);
    expect(params.threadId).toBe("worker");
    if (method === "thread/resume") {
      if (conflict) return { ok: false, reason: "already has an active writer" };
      f.history.unloaded = false;
      return ok({});
    }
    if (method === "turn/start") {
      f.followups.push({ id: "continued", status: "inProgress" });
      return ok({ turn: { id: "continued" } });
    }
    expect(params.expectedTurnId).toBe("continued");
    return lost ? { ok: false, reason: "disconnected" } : ok({ turnId: "continued" });
  }};
  const send = sender(rpc, f.original, "Keep the edits");
  expect(await send(false)).toEqual(refused("No active turn"));
  expect(await send(true)).toEqual(refused("active writer"));
  expect(writes).toEqual(["thread/resume"]);
  conflict = false;
  expect(await send(true)).toEqual({ kind: "delivered", turn: "continued" });
  expect(await send(true)).toEqual(refused("current turn"));
  expect(await send(false)).toEqual({ kind: "delivered", turn: "continued" });
  lost = true;
  expect(await send(false)).toMatchObject({ kind: "uncertain" });
  f.history.wrong = true;
  expect(await send(false)).toEqual(refused("assignment changed"));
  expect(writes).toEqual(["thread/resume", "thread/resume", "turn/start", "turn/steer", "turn/steer"]);
});
