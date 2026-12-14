import { afterEach, beforeEach, expect, test } from "bun:test";
import { reviewAssignments, type ResumeReview } from "../runtime/codex/author-review-assignments";
import { ReviewCheck } from "../runtime/codex/author-review-check";
import { codexSession } from "../runtime/codex/decode";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { reviewPrompts } from "../runtime/codex/review-panel-prompts";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { panelFixture } from "./codex-reviewer-receipts-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

async function fixture() {
  const f = await panelFixture(tree, true);
  const { pickup, owner } = f.panel;
  const prompt = reviewPrompts(pickup).council[0]!.instructions;
  function child(id: string) {
    const result = codexSession(f.threads.get(id), id, LOCAL_CODEX, "now");
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  const rpc: ProbeRpc = { request: f.reads.request, close() {} };
  const check = new ReviewCheck();
  const run = (ids: string[], attempted: ResumeReview["attempted"]) =>
    reviewAssignments(rpc, pickup, owner, ids.map(child), { spec: pickup.spec, slots: [2], attempted }, check);
  const set = (id: string, text: string) => { f.rows.get(id)![0]!.item.content = [{ type: "text", text }]; };
  return { run, set, prompt, calls: f.calls, rpc, check };
}

test("review resume identifies delegates by the exact assignment and retains missing and timeout outcomes", async () => {
  const { run, set, prompt, calls } = await fixture();
  set("b", prompt);
  expect(await run(["owner", "b"], { council_1: "timeout", council_2: "sent" }))
    .toEqual({ council_1: { id: "b", timedOut: true }, council_2: null });
  expect(calls).toEqual(["thread/read owner", "thread/turns/list b", "thread/items/list b"]);
  expect(await run([], { council_1: "sent" })).toEqual({ council_1: null });
});

test("ambiguous, changed and unrequested delegates cannot fill a seat", async () => {
  const { run, set, prompt, check } = await fixture();
  set("a", prompt);
  set("b", prompt);
  expect(await run(["a", "b"], { council_1: "sent" })).toBeUndefined();
  expect(check.refusal().reason).toContain("[assignment-duplicate]");
  expect(await run(["a"], {})).toBeUndefined();
  expect(check.refusal().reason).toContain("[assignment-replay]");
  expect(await run(["a"], { principal_engineer: "sent" })).toBeUndefined();
  set("a", prompt + " extra");
  expect(await run(["a"], { council_1: "sent" })).toBeUndefined();
  expect(check.refusal().reason).toContain("[assignment-prompt]");
  expect(check.refusal().reason).not.toContain(prompt);
});

test.each([["thread/turns/list", "assignment-turn"], ["thread/items/list", "assignment-message"]])(
  "an unreadable child %s blocks discovery without exposing native errors", async (method, stage) => {
    const { rpc, run, set, prompt, check } = await fixture();
    set("a", prompt);
    const read = rpc.request;
    rpc.request = async (name, params) => name === method ? { ok: false, reason: "sensitive" } : read(name, params);
    expect(await run(["a"], { council_1: "sent" })).toBeUndefined();
    expect(check.refusal().reason).toContain("[" + stage + "]");
    expect(check.refusal().reason).not.toContain("sensitive");
  });
