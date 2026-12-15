import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { assignmentCommand } from "../runtime/codex/review-assignment";
import { execute, liveAssignments } from "./managed-review-assignment-fixture";
import { managedResult } from "./managed-review-origin-fixture";
import { pendingReview, type ReviewController } from "./managed-review-pending";
import { reviewProjects } from "./review-package";

const reviewTree = reviewProjects();
let tree: ReturnType<typeof reviewTree>;
beforeEach(() => { tree = reviewTree(); });
afterEach(() => tree.cleanup());

const denied = { code: 1, output: "", error: "" };
const missing = async () => ({ ok: false, reason: "unavailable" } as const);

test("no managed command without independent approval, fresh native confirmation and the original first turn", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const { authority, stage } = liveAssignments(f);
  const approved = authority.invitation.read;
  authority.invitation.read = missing;
  await expect(stage(false)).rejects.toThrow();
  authority.invitation.read = approved;
  const confirmed = authority.confirmed;
  authority.confirmed = missing;
  await expect(stage(false)).rejects.toThrow();
  authority.confirmed = confirmed;
  f.confirmation.firstTurn = "changed";
  await expect(stage(false)).rejects.toThrow();
  f.confirmation.firstTurn = "review";
  f.threads.get("owner")!.thread.forkedFromId = "copied";
  await expect(stage(false)).rejects.toThrow();
  f.threads.get("owner")!.thread.forkedFromId = null;
  f.rows.get("owner")![0]!.item.content = [{ type: "text", text: "Review this plan." }];
  await expect(stage(false)).rejects.toThrow();
});

test("a live command is exclusive to the assigned child, exact seat and one unchanged invitation", async () => {
  const f = await managedResult(tree, true, "plan", true);
  const { authority, stage } = liveAssignments(f);
  const { cwd } = f.recipient.current;
  const child = "council-1";
  const first = f.rows.get(child)![0]!.item;
  const command = String(first.command);
  const run = (id = child, cmd = command, dir = cwd) => execute(cmd, id, dir);
  expect(await run()).toEqual(denied);
  const batch = await stage(false);
  try {
    for (const id of ["", "owner", "council-2", f.recipient.current.author.id]) expect(await run(id)).toEqual(denied);
    expect(await run(child, command, join(cwd, "docs"))).toEqual(denied);
    expect(await run(child, command.replace("council_1", "council_2"))).toEqual(denied);
    expect(await run(child, command + "x")).toEqual(denied);
    const approval = authority.invitation.read;
    authority.invitation.read = missing;
    expect(await run()).toEqual(denied);
    authority.invitation.read = approval;
    const confirm = authority.confirmed;
    authority.confirmed = missing;
    expect(await run()).toEqual(denied);
    authority.confirmed = confirm;
    const tip = f.listed.stdout;
    f.listed.stdout = tip.replaceAll(f.invitation.scope.publication.head, "f".repeat(40));
    expect(await run()).toEqual(denied);
    f.listed.stdout = tip;
    const snapshot = f.recipient.snapshot;
    f.recipient.snapshot = { ...snapshot, sessions: snapshot.sessions.filter(s => s.ref.id !== child) };
    expect(await run()).toEqual(denied);
    f.recipient.snapshot = snapshot;
    const thread = f.threads.get(child)!.thread;
    thread.forkedFromId = "copy";
    expect(await run()).toEqual(denied);
    thread.forkedFromId = null;
    const start = f.rows.get("owner")!.find(row => row.item.agentThreadId === child)!;
    start.item.kind = "completed";
    expect(await run()).toEqual(denied);
    start.item.kind = "started";
    first.command = command + " extra";
    expect(await run()).toEqual(denied);
    first.command = command;
    expect(await run()).toEqual({ code: 0, output: String(first.aggregatedOutput), error: "" });
    expect(await run()).toEqual(denied);
  } finally { await batch.close(); }
  expect(await run()).toEqual(denied);
}, 15_000);

test("changed specialist context, incomplete item pages and local pickup state block delivery", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const { authority, stage } = liveAssignments(f);
  const batch = await stage(true);
  try {
    const child = "b";
    const command = String(f.rows.get(child)![0]!.item.command);
    const run = () => execute(command, child, f.recipient.current.cwd);
    const graph = f.context.graph;
    f.context.graph += " extra";
    expect(await run()).toEqual(denied);
    f.context.graph = graph;
    const reads = authority.reads;
    authority.reads = { ...reads, request: async (method, params) => method === "thread/items/list"
      ? { ok: true, value: { data: [], nextCursor: "more" } } : reads.request(method, params) };
    expect(await run()).toEqual(denied);
    authority.reads = reads;
    tree.write(".git/spec-driven-pickup.json", "preserve");
    expect(await run()).toEqual(denied);
    expect(await Bun.file(join(tree.root, ".git/spec-driven-pickup.json")).text()).toBe("preserve");
  } finally { await batch.close(); }
});

test("a local helper command and a different invitation cannot replay managed output", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const first = f.rows.get("council-1")![0]!.item;
  const command = first.command;
  first.command = assignmentCommand(f.panel.panel.pickup, "council_1", {});
  expect((await f.compose()).ok).toBeFalse();
  first.command = command;
  f.confirmation.invitation.reviewTurn = f.invitation.reviewTurn = "another-review";
  expect((await f.compose()).ok).toBeFalse();
});

test("an incomplete receiver page cannot open the managed command service", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const { authority, stage } = liveAssignments(f);
  const reads = authority.reads;
  authority.reads = { ...reads, request: async (method, params) => method === "thread/items/list"
    ? { ok: true, value: { data: [], nextCursor: "more" } } : reads.request(method, params) };
  await expect(stage(false).then(batch => batch.close())).rejects.toThrow();
});

test.each(["empty batch", "missing report", "replaced command", "unresolved fork"] as const)(
  "the private controller stops before specialists on %s", async fault => {
    const f = await managedResult(tree, false, "plan", true);
    const live = liveAssignments(f);
    live.prepare(false);
    const events: string[] = [];
    const controller: ReviewController = {
      async capacity() { return 4; },
      async assign(stage, tasks) {
        events.push(stage);
        if (fault === "empty batch") return;
        for (const task of tasks) {
          expect(task.message.endsWith("\n" + task.command)).toBeTrue();
          const id = f.assignments.get(task.task_name.replaceAll("_", "-"))!;
          const result = await execute(task.command, id, f.recipient.current.cwd);
          expect(result.code).toBe(0);
          live.done.add(id);
        }
        const rows = f.rows.get("council-1")!;
        if (fault === "missing report") rows.pop();
        if (fault === "replaced command") rows[0]!.item.id = "substituted";
        events.push("returned");
      },
      async verifyCouncil() {
        events.push("verify");
        return { ok: false, reason: "Await the user decision." };
      },
      async waitForIdle() { events.push("idle"); },
      async synthesize() { events.push("synthesis"); return missing(); },
    };
    await expect(pendingReview("checkout", live.authority, controller)).rejects.toThrow(
      fault === "unresolved fork" ? "Await the user decision." : "Missing native review evidence");
    expect(events).toEqual(fault === "empty batch" ? ["council"]
      : fault === "unresolved fork" ? ["council", "returned", "verify"] : ["council", "returned"]);
    const first = f.rows.get("council-1")![0]!.item;
    expect(await execute(String(first.command), "council-1", f.recipient.current.cwd)).toEqual(denied);
  }, 15_000);
