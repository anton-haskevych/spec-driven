import { afterEach, beforeEach, expect, test } from "bun:test";
import { ReviewCheckpoint } from "../runtime/codex/review-checkpoint";
import { councilFirst } from "../runtime/codex/review-order";
import { join } from "node:path";
import { reviewAssignments } from "../runtime/codex/author-review-assignments";
import { codexSession } from "../runtime/codex/decode";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { readDelivery } from "../runtime/codex/review-delivery";
import { readDelegate } from "../runtime/codex/review-entry-native";
import { reviewPrompts } from "../runtime/codex/review-panel-prompts";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { message, panelFixture } from "./codex-reviewer-receipts-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

async function fixture(unloaded = false) {
  const f = await panelFixture(tree, true);
  const { pickup, owner } = f.panel;
  const child = codexSession(f.threads.get("a"), "a", LOCAL_CODEX, "now");
  if (!child.ok) throw Error(child.reason);
  const name = "council_1";
  const prompt = reviewPrompts(pickup).council[0]!.instructions;
  const task = { task_name: name, fork_turns: "none", message: prompt } as const;
  const token = Buffer.from(JSON.stringify({ pickup })).toString("base64url");
  const command = [process.execPath, join(pickup.root, "skills/spec/tools/runtime/codex/review-assignment.ts"), name, token].join(" ");
  const output = JSON.stringify({ pickup, seat: name, child: "a" }) + "\n" + prompt;
  const execution = { id: "read", type: "commandExecution", command, cwd: pickup.cwd,
    aggregatedOutput: output, status: "completed", exitCode: 0, truncated: false };
  const activity = (kind: string) => ({ id: kind, type: "subAgentActivity", kind, agentThreadId: "a", agentPath: "/root/" + name });
  const start = activity("started");
  const done = activity("completed");
  const parent = [f.rows.get("owner")![0]!.item, start, done];
  const items: Record<string, unknown>[] = [
    { ...message("Reading the assignment.", "commentary"), id: "before" }, execution, message("Check zero totals."),
  ];
  const rpc: ProbeRpc = {
    close() {},
    async request(method, params) {
      const id = String(params.threadId);
      const root = id === owner.id;
      const turn = { id: root ? "review" : "turn-a", status: root ? "inProgress" : "completed", items: root ? parent : items };
      const thread = f.threads.get(id)!.thread;
      if (method === "thread/read") return { ok: true, value: { thread: { ...thread, turns: [turn],
        status: root ? { type: "active", activeFlags: [] } : unloaded ? { type: "notLoaded" } : thread.status } } };
      if (method === "thread/turns/list") return { ok: true, value: { data: [turn], nextCursor: null } };
      if (method !== "thread/items/list" || params.turnId !== turn.id) throw Error("Unexpected read");
      const limit = Number(params.limit);
      return { ok: true, value: { data: turn.items.slice(0, limit).map(item => ({ turnId: turn.id, item })),
        nextCursor: limit < turn.items.length ? String(limit) : null } };
    },
  };
  const run = () => reviewAssignments(rpc, pickup, owner, unloaded ? [] : [child.value],
    { spec: pickup.spec, slots: [1], attempted: { council_1: "sent" } });
  return { run, items, parent, start, done, execution, output, task, rpc, pickup };
}

test("a direct child with no visible user message receives its canonical assignment by native command", async () => {
  const { run, task, rpc, pickup } = await fixture();
  const assigned = await run();
  expect(assigned?.council_1).toMatchObject({ id: "a" });
  expect(await readDelegate(rpc, pickup, task, assigned!.council_1!)).toMatchObject({
    status: "reported", turn: "turn-a", text: "Check zero totals.",
  });
});

test.each([false, true])("verified delivery keeps a silent child as a gap (unloaded: %s)", async unloaded => {
  const { run, items, task, rpc, pickup, execution } = await fixture(unloaded);
  items.pop();
  const idle = (await run())?.council_1;
  if (!idle) throw Error("Lost the verified assignment");
  const session = { source: LOCAL_CODEX, id: "a" };
  expect(await readDelegate(rpc, pickup, task, idle)).toEqual({ status: "idle", session, turn: "turn-a" });
  await expect(readDelivery(rpc, pickup, "a", {})).rejects.toThrow();
  items.push(message("   "));
  await expect(readDelegate(rpc, pickup, task, idle)).rejects.toThrow();
  const empty = (await run())?.council_1;
  if (!empty) throw Error("Lost the empty result");
  expect(await readDelegate(rpc, pickup, task, empty)).toEqual({ status: "empty", session, turn: "turn-a" });
  await expect(readDelivery(rpc, pickup, "a", {})).rejects.toThrow();
  execution.truncated = true;
  expect(await run()).toBeUndefined();
  await expect(readDelegate(rpc, pickup, task, empty)).rejects.toThrow();
});

test.each(["echo", "missing", "wrong-seat", "wrong-child", "no-start", "no-completion", "truncated", "cut", "extra",
  "wrong-cwd", "shell", "failed", "exit", "duplicate", "steering", "wrong-first", "late"])(
  "refuses %s evidence before assignment credit", async change => {
    const { run, items, parent, start, done, execution, output } = await fixture();
    if (change === "echo") items[1] = { ...message(output, "commentary"), id: "echo" };
    if (change === "missing") items.splice(1, 1);
    if (change === "wrong-seat") start.agentPath = done.agentPath = "/root/council_2";
    if (change === "wrong-child") done.agentThreadId = "b";
    if (change === "no-start") parent.splice(1, 1);
    if (change === "no-completion") parent.pop();
    if (change === "truncated") execution.truncated = true;
    if (change === "cut") execution.aggregatedOutput = output.slice(0, -1);
    if (change === "extra") execution.aggregatedOutput += "\n";
    if (change === "wrong-cwd") execution.cwd += "/sub";
    if (change === "shell") execution.command += " && true";
    if (change === "failed") execution.status = "failed";
    if (change === "exit") execution.exitCode = 1;
    if (change === "duplicate") items.splice(2, 0, { ...execution, id: "again" });
    if (change === "steering" || change === "wrong-first") items.splice(change === "steering" ? 2 : 0, 0,
      { type: "userMessage", id: "other", content: [{ type: "text", text: "Other assignment" }] });
    if (change === "late") items.push(items.splice(1, 1)[0]!);
    expect(await run()).toBeUndefined();
  });

test.each(["command", "output", "answer", "seat", "child", "event", "revision", "head", "owner", "orientation", "root", "cwd"])(
  "a change to %s after discovery cannot earn credit", async change => {
    const { run, items, task, rpc, pickup, execution, done } = await fixture();
    const assigned = await run();
    const assignment = assigned?.council_1;
    if (!assignment) throw Error("Expected a discovered assignment");
    if (change === "command") execution.id = "replacement";
    if (change === "output") execution.aggregatedOutput = task.message;
    if (change === "answer") items.at(-1)!.text = "Replacement report";
    if (change === "seat") done.agentPath = "/root/council_2";
    if (change === "child") execution.aggregatedOutput = execution.aggregatedOutput.replace('"child":"a"', '"child":"b"');
    if (change === "event") done.id = "replacement";
    if (change === "revision") pickup.revision = "stale";
    if (change === "head") pickup.head = "b".repeat(40);
    if (change === "owner") pickup.successor = "other";
    if (change === "orientation") pickup.orientation = "changed";
    if (change === "root") pickup.root += "/wrong";
    if (change === "cwd") pickup.cwd += "/wrong";
    await expect(readDelegate(rpc, pickup, task, assignment)).rejects.toThrow();
  });

test.each(["partial", "inconsistent", "other-turn", "extra-turn", "user-shell", "prior-command", "duplicate-seat", "annotated"])(
  "refuses %s native history without switching delivery methods", async change => {
    const { run, items, parent, start, task, rpc, execution } = await fixture();
    if (change === "user-shell") Object.assign(execution, { source: "userShell" });
    if (change === "prior-command") items.unshift({ ...execution, id: "other", command: "pwd" });
    if (change === "duplicate-seat") parent.push({ ...start, id: "another", agentThreadId: "b" });
    if (change === "annotated") items.unshift({ type: "userMessage", id: "annotated",
      content: [{ type: "text", text: task.message, textElements: [{ type: "mention" }] }] });
    const request = rpc.request;
    rpc.request = async (method, params) => {
      if (params.threadId === "a" && method === "thread/items/list" && params.limit !== 1) {
        const data = items.map(item => ({ item, turnId: change === "other-turn" ? "other" : "turn-a" }));
        if (change === "inconsistent") data[1]!.item = { ...execution, exitCode: 1 };
        return { ok: true, value: { data, nextCursor: change === "partial" ? "more" : null } };
      }
      if (params.threadId === "a" && method === "thread/turns/list" && change === "extra-turn")
        return { ok: true, value: { data: [{ id: "turn-a", status: "completed" }], nextCursor: "more" } };
      return request(method, params);
    };
    expect(await run()).toBeUndefined();
  });

test("the non-login native shell wrapper is exact and subsequent inspection remains possible", async () => {
  const { execution, items, run } = await fixture();
  execution.command = "/bin/zsh -c '" + execution.command + "'";
  Object.assign(execution, { source: "unifiedExecStartup" });
  items.splice(2, 0, { id: "inspect", type: "commandExecution", command: "cat docs/specs/checkout/progress.md" });
  expect((await run())?.council_1).toMatchObject({ id: "a" });
  execution.command += " # altered";
  expect(await run()).toBeUndefined();
});

test("a completed child evicted after a council batch is verified from the exact assignment and native activity", async () => {
  const { run, task, rpc, pickup, execution } = await fixture(true);
  const assigned = await run();
  expect(assigned?.council_1).toMatchObject({ id: "a" });
  expect(await readDelegate(rpc, pickup, task, assigned!.council_1!)).toMatchObject({
    status: "reported", turn: "turn-a", text: "Check zero totals.",
  });
  execution.aggregatedOutput += "changed";
  await expect(readDelegate(rpc, pickup, task, assigned!.council_1!)).rejects.toThrow();
  expect(await run()).toBeUndefined();
});

test("a packaged seat keeps its first native report across replay, including a stalled batch", async () => {
  const { run, task, items } = await fixture();
  const file = join(tree.root, "private");
  const replay = () => new ReviewCheckpoint(file, "route");
  replay().issue(task, [3], []);
  const assignment = (await run())!.council_1!;
  replay().observe(task, [3], [], assignment);
  expect(() => replay().observe(task, [4], [], assignment)).toThrow();
  expect(() => replay().observe(task, [3], ["other answer"], assignment)).toThrow();
  expect(() => replay().observe(task, [3], [], { id: "a" })).toThrow();
  items.at(-1)!.text = "Different advice.";
  const changed = (await run())!.council_1!;
  expect(() => replay().observe(task, [3], [], changed)).toThrow();
  replay().observe(task, [3], [], assignment);
});

test("parallel seats can finish out of order within a group, never across the council boundary", async () => {
  const { run } = await fixture();
  const template = (await run())!.council_1!;
  if (!template?.delivery) throw Error("Expected command delivery");
  const delivery = template.delivery;
  const seats = ["council_1", "council_2", "integration_architect", "prior_art_reviewer"];
  const assignments = Object.fromEntries(seats.map(seat => [seat, {
    id: seat, delivery: { ...delivery, seat, started: seat + "-start", completed: seat + "-end" },
  }]));
  const event = (index: number, kind: string) => {
    const seat = seats[index]!;
    return { agentPath: "/root/" + seat, agentThreadId: seat, id: seat + (kind === "started" ? "-start" : "-end"), kind };
  };
  const start = (i: number) => event(i, "started");
  const end = (i: number) => event(i, "completed");
  const council = [start(0), start(1), end(1), end(0)];
  const specialists = [start(2), start(3), end(3), end(2)];
  expect(councilFirst([...council, ...specialists], assignments)).toBeTrue();
  expect(councilFirst([...council.slice(0, 3), start(2), end(0), ...specialists.slice(1)], assignments)).toBeFalse();
  expect(councilFirst([...council, start(2), ...specialists], assignments)).toBeFalse();
});

test("a pending private fork cannot disappear and a verified answer cannot change", () => {
  const file = join(tree.root, "private");
  const replay = () => new ReviewCheckpoint(file, "route");
  const questions = ["Use the original total?"];
  replay().questions("specialists", questions, true);
  expect(() => replay().questions("specialists", [], false)).toThrow();
  replay().questions("specialists", questions, false);
  const rows = ["answered | Use the original total? | Yes"];
  expect(() => replay().answers(rows, true)).toThrow();
  replay().answers(rows, false);
  expect(() => replay().answers(["answered | Use the original total? | No"], true)).toThrow();
  replay().answers(rows, true);
});
