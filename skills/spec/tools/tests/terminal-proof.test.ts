import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import { inspectCandidate } from "../runtime/codex/candidate";
import { verifyTerminalDelivery } from "../runtime/codex/terminal-proof";
import { terminalProofFixture } from "./terminal-proof-fixture";

const inspected = inspectCandidate(join(import.meta.dir, "../../../.."));
if (!inspected.ok) throw Error(inspected.reason);
const assets = inspected.value;
const cwd = realpathSync(import.meta.dir);
const skill = join(assets.root, "skills/spec/SKILL.md");
const input = [{ type: "text", text: "pinned resume request" }, { type: "skill", name: "spec", path: skill }];

function fixture() {
  const target: InteractiveTarget = {
    cwd, branch: "feat/alpha-pr-a", mode: "resume", spec: "alpha", phase: "1", group: "A", commit: "a".repeat(40),
    installation: { ...assets, source: { ...LOCAL_CODEX }, skill },
  };
  const f = terminalProofFixture(target, { threadId: "fresh", input }, "/fixture/daemon.sock");
  return { ...f, verify: (signal?: AbortSignal) => verifyTerminalDelivery(f.delivery, f.reads, signal) };
}

test("post-delivery reads bind the sole live turn, canonical skill and independent load receipt", async () => {
  const f = fixture();
  f.message.item.content = [{ ...input[0], text_elements: [] }, input[1]];
  expect(await f.verify()).toEqual({ ok: true, value: true });
  const root = { method: "thread/read", args: { threadId: "fresh", includeTurns: false } };
  const turns = { method: "thread/turns/list", args: { threadId: "fresh", sortDirection: "desc", limit: 2 } };
  expect(f.calls).toEqual([root, turns,
    { method: "thread/items/list", args: { threadId: "fresh", turnId: "first", sortDirection: "asc", limit: 1 } },
    { method: "plugin/installed", args: { cwds: [cwd] } },
    { method: "skills/list", args: { cwds: [cwd], forceReload: true } },
    { method: "selection", args: { dir: cwd, source: LOCAL_CODEX } }, root, turns]);
});

test("matching paths and catalog never replace a unique, active, turn-specific selection", async () => {
  const mismatches: ((f: ReturnType<typeof fixture>) => void)[] = [
    f => { f.session.receipts = []; },
    f => { f.session.receipts = [f.receipt, f.receipt]; },
    f => { f.session.active = undefined; },
    f => { f.session.active = { kind: "codex-skill", turn: { id: "later", status: "inProgress" } }; },
    f => { f.receipt.assetsAtLoad.revision = "sha256:" + "0".repeat(64); },
    f => { f.receipt.assetsAtLoad.version = "stale"; },
    f => { f.receipt.assetsAtLoad.root = "/elsewhere"; },
    f => { f.receipt.result.threadId = "another"; },
    f => { f.receipt.result.turn.id = "another"; },
    f => { f.receipt.params.input = [input[1]]; },
    f => { f.receipt.cwd = "/other"; },
    f => { f.receipt.ref.source.key = "elsewhere"; },
    f => { f.canonical.enabled = false; },
    f => { f.plugin.localVersion = "stale"; },
  ];
  for (const change of mismatches) {
    const f = fixture();
    change(f);
    expect((await f.verify()).ok, String(change)).toBeFalse();
  }
});

test("a different root, turn or first user item cannot confirm delivery", async () => {
  for (const patch of [
    { id: "old" }, { cwd: cwd + "/nested" }, { name: "alpha execute 1" }, { parentThreadId: "owner" },
    { forkedFromId: "old" }, { attachedToThreadId: "old" }, { ephemeral: true }, { threadSource: "subagent" },
    { source: { subAgent: {} } }, { status: { type: "idle" } }, { status: { type: "active", activeFlags: ["waitingOnApproval"] } },
  ]) {
    const f = fixture();
    Object.assign(f.thread, patch);
    expect((await f.verify()).ok).toBeFalse();
  }
  for (const content of [
    [input[0]], [input[1], input[0]], [...input, input[1]], [{ ...input[0], text: "other" }, input[1]],
    [{ ...input[0], textElements: [{}] }, input[1]], [input[0], { ...input[1], path: "/alternate" }],
  ]) {
    const f = fixture();
    f.message.item.content = content;
    expect((await f.verify()).ok).toBeFalse();
  }
  const f = fixture();
  f.message.turnId = "other";
  expect((await f.verify()).ok).toBeFalse();
  f.message.turnId = "first";
  f.message.item.type = "agentMessage";
  expect((await f.verify()).ok).toBeFalse();
});

test("incomplete history, a later turn and a changed counterpart during selection all refuse", async () => {
  for (const event of ["cursor", "second", "turn", "source", "root", "endpoint", "lost"]) {
    const f = fixture();
    const { request, read } = f.reads;
    f.reads.request = async (input, signal) => {
      if (input.method === "thread/turns/list") {
        if (event === "cursor") return { ok: true, value: { data: [f.turn], nextCursor: "more" } };
        if (event === "second") return { ok: true, value: { data: [f.turn, f.turn], nextCursor: null } };
      }
      return request(input, signal);
    };
    f.reads.read = async (...args) => {
      if (event === "turn") f.turn.id = "new";
      if (event === "source") f.reads.source.key = "other";
      if (event === "root") f.thread.cwd = "/changed";
      if (event === "lost") throw Error("lost reply");
      return read(...args);
    };
    if (event === "endpoint") f.delivery.endpoint = "/another";
    expect((await f.verify()).ok, event).toBeFalse();
  }
});

test("cancellation bounds even a silent native read", async () => {
  const f = fixture();
  const cancel = new AbortController();
  f.reads.request = () => {
    cancel.abort();
    return new Promise<never>(() => {});
  };
  expect((await f.verify(cancel.signal)).ok).toBeFalse();
  expect((await f.verify(cancel.signal)).ok).toBeFalse();
});
