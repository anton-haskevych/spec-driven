import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, linkSync, mkdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { validClaudePickup, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import { claudePickupAuthority } from "../runtime/claude/pickup-authority";
import { legacyClaudeRef } from "../sessions/own";
import { createTree, type Tree } from "./tree";

type Scope = Parameters<ClaudePickupAuthority["read"]>[0];
const signal = new AbortController().signal;
const pack = '<spec-pack spec="checkout" mode="resume">\nStage A for Phase 4. Stop after orientation.\n</spec-pack>';
let tree: Tree;
beforeEach(() => { tree = createTree("pickup-transcript-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const home = realpathSync(tree.root);
  const cwd = join(home, "project");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  const own = legacyClaudeRef(crypto.randomUUID());
  const assetsAtEntry = { root: "/claude", version: "2.85.0", revision: "sha256:" + "a".repeat(64) };
  const scope: Scope = {
    action: "resume", request: "resume checkout 4\n", generation: crypto.randomUUID(),
    packDigest: Bun.CryptoHasher.hash("sha256", pack, "hex"),
    receipt: { kind: "claude-entry", selectionId: crypto.randomUUID(), ref: own, pid: 42, procStart: "start",
      cwd, common: join(cwd, ".git"), gitDir: join(cwd, ".git"), scope: "user", assetsAtEntry },
    codex: { ...assetsAtEntry, root: "/codex", id: "spec-driven@spec-driven-marketplace", enabled: true },
    confirmation: { own, cwd, holder: { host: "local", user: "fixture" }, originKey: "origin", plan: "files", recordHead: null,
      spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", docs: "main",
      head: "b".repeat(40), main: "c".repeat(40) },
  };
  const row = (type: string, parentUuid: string | null) => ({
    type, parentUuid, uuid: crypto.randomUUID(), isSidechain: false, cwd, sessionId: own.id,
  });
  const user = (index: number, content: string, parent: string | null) => {
    const promptId = crypto.randomUUID();
    return { ...row("user", parent), entrypoint: "cli", promptSource: "typed", turnOrigin: "human", userType: "external",
      promptId, turnPromptId: promptId, turnPosition: { promptIndex: index, turnIndex: index }, message: { role: "user", content } };
  };
  const request = user(1, "resume checkout 4", null);
  const attachment = row("attachment", request.uuid);
  const use = { ...row("assistant", attachment.uuid),
    message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "tool-1", name: "Bash" }] } };
  const file = tree.write("projects/-fixture/" + own.id + ".jsonl", "");
  const write = (...rows: unknown[]) => appendFileSync(file, rows.map(entry => JSON.stringify(entry)).join("\n") + "\n");
  write({ type: "data-flow-records" }, request, attachment, use);
  return { home, file, scope, request, use, row, user, write };
}

async function oriented() {
  const f = fixture();
  const reader = claudePickupAuthority(f.home);
  const orientation = await reader.read(f.scope, signal);
  if (!orientation.ok) throw Error(orientation.reason);
  expect(validClaudePickup(f.scope, orientation.value)).toBeTrue();
  expect(orientation.value.turn).toBe(f.request.uuid);
  expect(reader.stageA("substitute pack").ok).toBeFalse();
  const presentation = reader.stageA(pack);
  if (!presentation.ok) throw Error(presentation.reason);
  expect(presentation.value).not.toMatch(/Pickup check|Reply “/);
  const result = { ...f.row("user", f.use.uuid), message: {
    role: "user", content: [{ type: "tool_result", tool_use_id: "tool-1", content: "Yes, resume" }],
  } };
  const thinking = { ...f.row("assistant", result.uuid), message: { role: "assistant", content: [{ type: "thinking" }] } };
  const final = { ...f.row("assistant", thinking.uuid), message: {
    role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: presentation.value }],
  } };
  const stop = { ...f.row("system", final.uuid), subtype: "stop_hook_summary" };
  const duration = { ...f.row("system", stop.uuid), subtype: "turn_duration" };
  const attachment = f.row("attachment", duration.uuid);
  const reply = f.user(2, "Go ahead!", attachment.uuid);
  const scope: Scope = { ...f.scope, action: "confirm", receipt: { ...f.scope.receipt, selectionId: crypto.randomUUID() } };
  const confirm = () => claudePickupAuthority(f.home).read(scope, signal);
  const complete = () => f.write(result, thinking, final, stop, duration, attachment, reply);
  return { ...f, final, reply, scope, complete, confirm, stop };
}

test("only the exact preceding Stage A and a separate local typed CLI reply produce the paired decision", async () => {
  const f = await oriented();
  expect((await f.confirm()).ok).toBeFalse();
  f.complete();
  const authority = claudePickupAuthority(f.home);
  const confirmed = await authority.read(f.scope, signal);
  if (!confirmed.ok) throw Error(confirmed.reason);
  expect(validClaudePickup(f.scope, confirmed.value)).toBeTrue();
  expect(confirmed.value).toMatchObject({ kind: "confirmed-resume", turn: f.reply.uuid, completed: f.request.uuid });
  expect(JSON.stringify(confirmed)).not.toContain("Yes, resume");
  const next = f.row("assistant", f.reply.uuid);
  f.write({ ...next, message: { role: "assistant", content: [{ type: "tool_use", name: "Bash", id: "tool-2" }] } });
  expect(await authority.read(f.scope, signal)).toEqual(confirmed);
  f.write(f.user(3, "Wait", next.uuid));
  expect((await authority.read(f.scope, signal)).ok).toBeFalse();
});

test.each(["other reply", "SDK", "unknown", "meta", "sidechain", "fork", "session", "cwd", "tool result", "turn", "duplicate"])(
  "%s evidence cannot provide a personal confirmation", async change => {
    const f = await oriented();
    const { reply } = f;
    if (change === "other reply") reply.message.content = "Yes, resume and publish";
    if (change === "SDK") Object.assign(reply, { rowSource: "local", promptSource: "sdk", turnOrigin: "sdk" });
    if (change === "unknown") reply.promptSource = "unknown";
    if (change === "meta") Object.assign(reply, { isMeta: true });
    if (change === "sidechain") reply.isSidechain = true;
    if (change === "fork") reply.parentUuid = f.request.uuid;
    if (change === "session") reply.sessionId = crypto.randomUUID();
    if (change === "cwd") reply.cwd += "-other";
    if (change === "tool result") Object.assign(reply.message, { content: [{ type: "tool_result", content: "Yes, resume" }] });
    if (change === "turn") reply.turnPromptId = f.request.promptId;
    if (change === "duplicate") reply.uuid = f.request.uuid;
    f.complete();
    expect((await f.confirm()).ok).toBeFalse();
  });

test.each(["request", "floor", "holder", "package", "process", "scope", "content", "question", "stop", "partial"])(
  "a changed %s cannot reuse an earlier decision", async change => {
    const f = await oriented();
    const { scope, final } = f;
    if (change === "request") scope.request = "resume checkout 2";
    if (change === "floor") scope.generation = crypto.randomUUID();
    if (change === "holder") scope.confirmation.holder.user = "other";
    if (change === "package") scope.codex.revision = "sha256:" + "e".repeat(64);
    if (change === "process") scope.receipt.pid++;
    if (change === "scope") scope.confirmation.recordHead = "b".repeat(40);
    if (change === "content") final.message.content[0]!.text = final.message.content[0]!.text.replace("Stage A", "Stage B");
    if (change === "question") final.message.content[0]!.text += "\nAnother question?";
    if (change === "stop") final.message.stop_reason = "tool_use";
    f.complete();
    if (change === "partial") appendFileSync(f.file, '{"type":"user"');
    expect((await f.confirm()).ok).toBeFalse();
  });

test.each(["duplicate", "prefix", "symlink", "hardlink", "replacement"])("refuses %s transcript files", async change => {
  const f = await oriented();
  f.complete();
  const other = join(f.home, "other");
  if (change === "duplicate") tree.write("projects/another/" + f.scope.receipt.ref.id + ".jsonl", "{}\n");
  if (change === "prefix") renameSync(f.file, f.file.replace(".jsonl", "-other.jsonl"));
  if (change === "symlink") { renameSync(f.file, other); symlinkSync(other, f.file); }
  if (change === "hardlink") linkSync(f.file, other);
  if (change === "replacement") { renameSync(f.file, other); writeFileSync(f.file, await Bun.file(other).bytes()); }
  expect((await f.confirm()).ok).toBeFalse();
});

test("cancelled observations and invalid requests yield no question or transcript output", async () => {
  const f = fixture();
  const reader = claudePickupAuthority(f.home);
  expect((await reader.read(f.scope, AbortSignal.abort())).ok).toBeFalse();
  const result = await reader.read({ ...f.scope, request: "resume other 4" }, signal);
  expect(result.ok).toBeFalse();
  expect(reader.stageA(pack).ok).toBeFalse();
  expect(JSON.stringify(result)).not.toContain("resume checkout 4");
});
