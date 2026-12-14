import { afterEach, beforeEach, expect, test } from "bun:test";
import { verifyReviewerReceipts } from "../runtime/codex/reviewer-receipts";
import { assessment, message, panelFixture } from "./codex-reviewer-receipts-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

type Fixture = Awaited<ReturnType<typeof panelFixture>>;
const verify = (f: Fixture) => verifyReviewerReceipts(f.reads, f.panel, f.record);

test("one report and four explicit gaps survive paginated reads without granting approval", async () => {
  const f = await panelFixture(tree);
  expect(await verify(f)).toEqual({ ok: true, value: [
    { role: "principal-engineer", verdict: "sound" },
    { role: "integration-architect", gap: "failed" },
    { role: "adversarial-tester", gap: "empty" },
    { role: "code-quality-reviewer", gap: "timeout" },
    { role: "prior-art-reviewer", gap: "missing" },
  ] });
  expect(f.calls.every((s) => /^thread\/(read|turns\/list|items\/list) (owner|[a-d])$/.test(s))).toBe(true);
});

test("all five reports can disagree without changing verification of participation", async () => {
  const f = await panelFixture(tree, true);
  expect(await verify(f)).toMatchObject({ ok: true, value: [
    { verdict: "sound" }, { verdict: "rethink" }, { verdict: "fix-then-proceed" }, { verdict: "sound" }, { verdict: "sound" },
  ] });
});

test("a lost acknowledgement requires the independently verified original orientation", async () => {
  const f = await panelFixture(tree);
  delete f.panel.pickup.reviewTurn;
  expect((await verify(f)).ok).toBe(true);
  f.panel.pickup.orientation = "wrong";
  expect((await verify(f)).ok).toBe(false);
});

test("the selected author is bound in the specialist assignment even when the pickup and caller change together", async () => {
  const f = await panelFixture(tree);
  f.panel.author.id = f.panel.pickup.outgoing = "substitute";
  expect((await verify(f)).ok).toBe(false);
});

test("an extra turn invalidates a one-shot report even when the selected turn still comes first", async () => {
  const f = await panelFixture(tree);
  const original = f.reads.request;
  f.reads.request = async (method, params) => method === "thread/turns/list" && params.threadId === "a"
    ? { ok: true, value: { data: [{ id: "turn-a", status: "completed" }], nextCursor: "another" } }
    : original(method, params);
  expect((await verify(f)).ok).toBe(false);
});

test("recorded gaps must match the observed outcome", async () => {
  const f = await panelFixture(tree);
  f.record.text = f.record.text.replace("| failed |", "| empty |");
  expect((await verify(f)).ok).toBe(false);
});

test("an idle delegate with only commentary earns no credit even if commentary mentions a verdict", async () => {
  const f = await panelFixture(tree);
  f.rows.get("a")![1]!.item = message(assessment("sound"), "commentary");
  expect((await verify(f)).ok).toBe(false);
  f.record.text = f.record.text.replace("[principal-engineer]", "[]").replace("| sound |", "| idle |");
  expect((await verify(f)).ok).toBe(true);
});

test.each(["author", "owner", "source", "delegate", "reader", "child", "unoriented", "turn", "duplicate", "alias", "override"])(
  "rejects invalid %s selection before reading a transcript", async (change) => {
    const f = await panelFixture(tree);
    const { owner, author, pickup } = f.panel;
    const a = f.seats[0]!.delegate!;
    if (change === "author") author.id = "other";
    if (change === "owner") owner.id = author.id;
    if (change === "source") owner.source.key = "foreign";
    if (change === "delegate") a.session.source.key = "foreign";
    if (change === "reader") f.reads.source.key = "foreign";
    if (change === "child") a.session.id = "author-child";
    if (change === "unoriented") delete pickup.orientation;
    if (change === "turn") pickup.reviewTurn = "replaced";
    if (change === "duplicate") a.session.id = "b";
    if (change === "alias") {
      author.id = pickup.outgoing = "abcd1234-0000-0000-0000-000000000000";
      a.session.id = author.id.toUpperCase().replaceAll("-", "");
    }
    if (change === "override") tree.write(".codex/agents/integration-architect.toml", 'developer_instructions = "Review."');
    expect((await verify(f)).ok).toBe(false);
    expect(f.calls).toEqual([]);
  },
);

test.each(["request", "prompt", "parent", "fork", "cwd", "turn", "later", "trailing", "duplicate", "busy", "timeout", "failed"])(
  "rejects mismatched native %s evidence", async (change) => {
    const f = await panelFixture(tree);
    const child = f.threads.get("a")!.thread;
    const items = f.rows.get("a")!;
    if (change === "request") f.panel.pickup.head = "b".repeat(40);
    if (change === "prompt") items[0]!.item = f.rows.get("b")![0]!.item;
    if (change === "parent") child.parentThreadId = "author";
    if (change === "fork") child.forkedFromId = "owner";
    if (change === "cwd") child.cwd = "/different";
    if (change === "turn") f.seats[0]!.delegate!.turn = "other";
    if (change === "later") items[1]!.turnId = "other";
    if (change === "trailing") items.push({ turnId: "turn-a", item: { id: "late", type: "commandExecution" } });
    if (change === "duplicate") items[1]!.item.id = "start";
    if (change === "busy") child.status = { type: "active" };
    if (change === "timeout") delete f.seats[3]!.delegate!.timedOut;
    if (change === "failed") f.statuses.set("a", "failed");
    expect((await verify(f)).ok).toBe(false);
  },
);

test.each(["rethink", "approved", "~~sound~~", "sound\n- verdict: rethink", "sound\n" + assessment("sound")])(
  "does not credit a false or ambiguous verdict %s", async (value) => {
    const f = await panelFixture(tree);
    f.rows.get("a")![1]!.item = message(assessment(value));
    expect((await verify(f)).ok).toBe(false);
  },
);

test.each(["citation", "example", "plain", "unphased", "steering", "omitted"])("ignores %s as final evidence", async (change) => {
  const f = await panelFixture(tree);
  const items = f.rows.get("a")!;
  const original = assessment("sound");
  if (change === "citation") items[1]!.item = message("> " + original.replaceAll("\n", "\n> "));
  if (change === "example") items[1]!.item = message("~~~\n" + original + "\n~~~");
  if (change === "plain") items[1]!.item = message("I think this is sound");
  if (change === "unphased") delete items[1]!.item.phase;
  if (change === "steering") items.splice(1, 0, { turnId: "turn-a", item: { id: "extra", type: "userMessage" } });
  if (change === "omitted") items.pop();
  expect((await verify(f)).ok).toBe(false);
});

test.each(["a | sound", "b | failed", "c | empty", "d | timeout", "- | missing"])(
  "changing the written ID for %s cannot direct the reader elsewhere", async (row) => {
    const f = await panelFixture(tree);
    f.record.text = f.record.text.replace(row, "foreign" + row);
    expect((await verify(f)).ok).toBe(false);
    expect(f.calls.join(" ")).not.toContain("foreign");
  },
);

test.each(["lost", "cycle", "endless", "resumed", "source", "panel", "document", "exception"])(
  "fails closed on %s during observation", async (change) => {
    const f = await panelFixture(tree);
    const original = f.reads.request;
    let count = 0;
    f.reads.request = async (method, params) => {
      count++;
      if (method === "thread/items/list" && params.threadId === "a" && params.cursor) {
        if (change === "lost") return { ok: false, reason: "disconnected" };
        if (change === "exception") throw Error("private report");
        if (change === "cycle" || change === "endless") return { ok: true, value: {
          data: [{ turnId: "turn-a", item: { id: String(count), type: "reasoning" } }],
          nextCursor: change === "cycle" ? "1" : String(count),
        } };
        if (change === "resumed") f.threads.get("a")!.thread.updatedAt++;
        if (change === "source") f.reads.source.key = "other";
        if (change === "panel") f.panel.pickup.revision = "new";
        if (change === "document") f.record.text += "\nnew";
      }
      return original(method, params);
    };
    const result = await verify(f);
    expect(count).toBeLessThanOrEqual(64);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("private report");
  },
);

test.each(["\n", "  \n\t\n", "\r\n"])("accepts a Markdown blank line before the first verdict item (%j)", async gap => {
  const f = await panelFixture(tree);
  f.rows.get("a")![1]!.item = message(assessment("sound").replace("\n- verdict:", "\n" + gap + "- verdict:"));
  expect((await verify(f)).ok).toBe(true);
});

test.each(["comment", "<!-- hidden -->", "- a different item", "> quoted", "\u200b"])(
  "intervening nonblank content cannot precede the verified verdict (%s)", async line => {
    const f = await panelFixture(tree);
    f.rows.get("a")![1]!.item = message(assessment("sound").replace("\n- verdict:", "\n\n" + line + "\n- verdict:"));
    expect((await verify(f)).ok).toBe(false);
  },
);
