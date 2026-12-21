import { test, expect } from "bun:test";
import { deliverWorkerMessage } from "../runtime/codex/worker-message";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { assignedWorker, nativeFixture, ok, worker } from "./crew-native-fixture";

test("a pre-upgrade held babysitter resumes the original group and reports only after the new turn settles", async () => {
  const f = nativeFixture();
  await f.host.refresh();
  const started = await f.host.launch({ cwd: f.lane, title: "alpha babysit A",
    brief: "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · PR group A · tree " + f.lane,
    args: ["babysit", "alpha", "A", "hold"] });
  expect(started.ok).toBeTrue();
  const original = worker(f.lane);
  original.reservation.target = { kind: "babysit", spec: "alpha", id: "A" };
  original.reservation.checkout = { branch: "feat/alpha-pr-a", head: "c".repeat(40), hold: true };
  f.handles.push(original);
  f.rootActions.push({ type: "commandExecution", id: "pr-wait", cwd: f.lane, source: "agent", command: "pr wait 32",
    status: "completed", processId: null, exitCode: 0 },
    { type: "agentMessage", id: "earlier", phase: "final_answer", text: "Which merge method?" });
  f.complete();
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("handed off");
  expect(await f.host.confirm(original)).toBeTrue();
  const sends: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    if (method !== "turn/start") return f.rpc.request(method, params);
    sends.push(String(params.threadId));
    f.followups.unshift({ id: "continued", status: "inProgress" });
    return ok({ turn: { id: "continued" } });
  }};
  const resume = () => deliverWorkerMessage(rpc, original, "Continue fixes under the hold", true, () => {});
  await expect(resume()).resolves.toContain("resumed turn continued");
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  await expect(resume()).rejects.toThrow("current turn");
  expect(sends).toEqual(["worker"]);
  const latest = f.followups[0]!;
  latest.status = "completed";
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  latest.actions = [{ type: "agentMessage", phase: "final_answer", id: "done", text: "Held for review" }];
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("Held for review");
  expect(await f.host.confirm(original)).toBeTrue();
  latest.actions.unshift({ type: "agentMessage", id: "later", phase: "commentary", text: "Checking the result" });
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  original.reservation.checkout.hold = false;
  await expect(resume()).rejects.toThrow("assignment changed");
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
  const send = (resume: boolean) => deliverWorkerMessage(rpc, f.original, "Keep the edits", resume, () => {});
  await expect(send(false)).rejects.toThrow("No active turn");
  await expect(send(true)).rejects.toThrow("active writer");
  expect(writes).toEqual(["thread/resume"]);
  conflict = false;
  expect(await send(true)).toContain("resumed turn continued");
  await expect(send(true)).rejects.toThrow("current turn");
  expect(await send(false)).toContain("steered turn continued");
  lost = true;
  await expect(send(false)).rejects.toThrow("Delivery unconfirmed");
  f.history.wrong = true;
  await expect(send(false)).rejects.toThrow("assignment changed");
  expect(writes).toEqual(["thread/resume", "thread/resume", "turn/start", "turn/steer", "turn/steer"]);
});
