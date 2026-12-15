import { afterEach, beforeEach, expect, test } from "bun:test";
import { launchTitle } from "../launch/title";
import { handoffReport } from "./support/runtime/codex/worker-group-coverage";
import { workerArchive } from "./support/runtime/codex/worker-archive";
import type { WorkerHistory } from "../runtime/codex/worker-activity";
import type { WorkerInput } from "../runtime/codex/worker-start-native";
import { nativeThread } from "./codex-fixture";
import { lifecycleFixture } from "./worker-lifecycle-fixture";
import { processFixture } from "./worker-process-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("archive-check-"); });
afterEach(() => tree.cleanup());

const assignment: WorkerInput = [{ type: "text", text: "assignment" }, { type: "skill", name: "spec", path: "/plugin/SKILL.md" }];
const footer = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next nothing · servers stopped none";

test.each(["descendant", "continuation", "terminal", "input", "late command", "ack", "reservation", "archive missing",
  "survivor", "history", "resumed", "returned helper"])("native archive refuses %s drift", async fault => {
  const handle = await lifecycleFixture(tree).owned();
  const { session: { id }, reservation: { cwd, target } } = handle;
  const process = processFixture(handle);
  const receipt = process.capture();
  if (!receipt) throw Error("missing finite witness");
  process.listing.stdout = process.parent;
  let sent = false, held = true;
  const user = { id: "input", type: "userMessage", content: fault === "input" ? [] : assignment };
  const history: WorkerHistory = async call => {
    if (call.method === "thread/backgroundTerminals/list") {
      expect(sent).toBeFalse();
      return page(fault === "terminal" ? [{ processId: "42" }] : []);
    }
    if (call.method === "thread/turns/list") {
      if (fault === "reservation") held = false;
      return page([{ id: fault === "continuation" ? "later" : handle.turn, status: "completed" }]);
    }
    if (call.method === "thread/items/list") {
      const final = { id: "reply", type: "agentMessage", phase: "final_answer", text: footer };
      const command = { ...process.item, aggregatedOutput: sent && fault === "history" ? "changed" : "output" };
      const items = fault === "late command" ? [command, final, user] : [final, command, user];
      return page(items.map(item => ({ turnId: handle.turn, item })));
    }
    return metadata(call, sent, fault, { ...nativeThread(id, cwd).thread, createdAt: 1, sessionId: id,
      ephemeral: false, name: launchTitle(target.spec, "execute", target.id) });
  };
  const native = workerArchive({ assignment, footer, receipt, handle, history, current: async () => true,
    archiveThread: async () => { sent = true; return { ok: true, value: fault === "ack" ? { accepted: true } : {} }; } });
  const signal = new AbortController().signal;
  const reply = await native.archive({ action: "archive", id: "control", handle }, signal,
    { stillReserved: () => held, refresh: async () => held });
  expect(sent).toBe(["ack", "archive missing", "survivor", "history", "resumed", "returned helper"].includes(fault));
  expect(reply.ok).toBe(sent && fault !== "ack");
  if (fault === "survivor") process.listing.stdout += process.rows[1]!;
  const result = await native.archived({ handle, assignment, read: history, processes: async () => { throw Error("unexpected"); },
    closeOut: async () => ({ ok: true, value: { handle, facts: {
      kind: "execute", tree: cwd, claimLive: false, dirty: false, pushed: true, handedOff: true,
    } } }) }, signal);
  expect(result.ok).toBeFalse();
});

function page(data: object[]) {
  return { ok: true, value: { data, nextCursor: null } } as const;
}

function metadata(call: Extract<Parameters<WorkerHistory>[0], { method: "thread/read" | "thread/list" }>,
  sent: boolean, fault: string, root: object) {
  const thread = { ...root, status: { type: sent && fault !== "resumed" ? "notLoaded" : "idle" } };
  if (call.method === "thread/read") return { ok: true, value: { thread } } as const;
  expect(call.sourceKinds).toContain("subAgentThreadSpawn");
  expect(call.modelProviders).toEqual([]);
  if ("ancestorThreadId" in call)
    return page(call.archived && (fault === "descendant" || sent && fault === "returned helper") ? [{ id: "child" }] : []);
  return page(call.archived === sent && !(sent && fault === "archive missing") ? [thread] : []);
}

test("group close relies on the stamped handoff and rejects conflicting terminal evidence", () => {
  const head = "a".repeat(40);
  const stamp = "Crew command " + "b".repeat(64);
  const report = ["Committed " + head, footer, "Handed off."].join("\n");
  const output = stamp + "\n" + report + "\n";
  const fenced = "**Task complete.**\n\n```text\n" + report + "\n```";
  for (const answer of [fenced, report, output, footer]) {
    expect(handoffReport(output, head, footer, answer)).toBe(report);
  }
  for (const answer of ["", "Handoff failed.\n" + fenced, fenced.slice(0, -3), fenced + "\nStill blocked", footer + "\n" + fenced,
    fenced.replace("wrong 0", "wrong 1"), fenced.replace(head, "c".repeat(40)), output.replace(stamp, stamp + "f")])
    expect(handoffReport(output, head, footer, answer)).toBeUndefined();
  for (const bad of [report, output.replace(head, "c".repeat(40)), output.replace("wrong 0", "wrong 1"),
    output.replace("Handed off.", "Pending"), output + footer])
    expect(handoffReport(bad, head, footer, fenced)).toBeUndefined();
});
