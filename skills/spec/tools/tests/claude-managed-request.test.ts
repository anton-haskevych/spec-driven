import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { managedHandoff, managedPickup, managedPreview, type ClaudeApprovals } from "../runtime/claude/managed-request-authority";
import { managedTarget, runClaudeManagedRequest } from "../runtime/claude/managed-request";
import { attempt } from "../runtime/claude/file-bindings";
import { handoffFixture } from "./claude-handoff-authority-fixture";
import { createTree, type Tree } from "./tree";

type Scope = Parameters<ClaudeApprovals["handoff"]>[0];
const signal = new AbortController().signal;
let tree: Tree;
beforeEach(() => { tree = createTree("managed-request-"); });
afterEach(() => tree.cleanup());

function active(scope: Scope): Scope {
  const selectionId = crypto.randomUUID();
  const caller = { ...scope.caller, selectionId };
  return "board" in scope ? { ...scope, selectionId, caller, board: { ...scope.board, selectionId } }
    : { ...scope, selectionId, caller };
}

test("only exact named requests enter, with decisions and all identity fields outside agent input", async () => {
  const resume = { request: "resume alpha phase 2f", step: "confirm", action: "resume" };
  expect(managedTarget(resume)).toMatchObject({ spec: "alpha", phase: "2f" });
  const handoff = { ...resume, request: "handoff alpha 2f\n", action: "handoff" };
  for (const action of ["file-note", "publish", "reconcile"]) {
    expect(managedTarget({ ...handoff, action, note: "Done." })).toBeDefined();
    expect(managedTarget({ ...handoff, action })).toBeUndefined();
  }
  for (const command of [handoff, resume]) {
    expect(await runClaudeManagedRequest(command)).toMatchObject({ ok: false, reason: "Independent controller approval unavailable." });
    for (const delta of [{ approved: true }, { turn: "reply" }, { receipt: {} }, { caller: {} }, { generation: "x" },
      { request: "resume alpha" }, { request: command.request + " --confirmed" }, { note: "override" },
      { request: "handoff alpha 2f\nYes" }, { action: "release" }, { action: "retry" }, { retry: true }, { step: "yes" }])
      expect(managedTarget({ ...command, ...delta })).toBeUndefined();
  }
});

test("pickup rechecks the initiating caller, separate reply and independent approval on every read", async () => {
  const f = await handoffFixture(tree, "files");
  const { pickup } = f.stageB;
  const { scope } = pickup;
  const caller = { ...scope.receipt, selectionId: crypto.randomUUID() };
  const rows = readFileSync(f.file, "utf8").split("\n");
  const end = rows.findIndex(row => row.includes(pickup.turn));
  expect(end).toBeGreaterThan(0);
  writeFileSync(f.file, rows.slice(0, end + 1).join("\n") + "\n");
  let allowed = true;
  const approvals: ClaudeApprovals = {
    async pickup(evidence) {
      return allowed && evidence.turn === pickup.turn && evidence.completed === pickup.completed
        ? { ok: true, value: true } : { ok: false, reason: "revoked" };
    },
    async handoff() { throw Error("unexpected handoff"); },
  };
  const source = managedPickup(f.home, caller, approvals);
  expect((await managedPickup(f.home, caller).authority.read(scope, signal)).ok).toBeFalse();
  const changed = managedPickup(f.home, { ...caller, procStart: "later" }, approvals);
  expect((await changed.authority.read(scope, signal)).ok).toBeFalse();
  expect(await source.authority.read(scope, signal)).toEqual({ ok: true, value: pickup });
  allowed = false;
  expect((await source.authority.read(scope, signal)).ok).toBeFalse();
});

test.each(["sync", "start"] as const)("first %s needs its own native answer and independent permission", async step => {
  const f = await handoffFixture(tree, "files");
  const pickup = f.stageB.pickup.scope;
  const caller = { ...pickup.receipt, selectionId: crypto.randomUUID() };
  const pack = "First start of the next eligible phase.";
  const scope = { ...pickup, receipt: caller, action: "resume", confirmation: { ...pickup.confirmation, fresh: true },
    firstStart: { step, prior: "3" }, packDigest: Bun.CryptoHasher.hash("sha256", pack, "hex") } as const;
  const text = step === "sync" ? "Yes, sync" : "start phase 4";
  const ordinary: ClaudeApprovals = {
    async pickup() { throw Error("a resume grant cannot approve a first start"); },
    async handoff() { throw Error("unexpected handoff"); },
  };
  const source = managedPickup(f.home, caller);
  f.turns.user(scope.request.trim());
  expect((await source.authority.read(scope, signal)).ok).toBeTrue();
  const prompt = source.stageA(pack);
  if (!prompt.ok) throw Error(prompt.reason);
  expect(prompt.value).toContain(step === "sync" ? text : "start shared execution");
  expect(prompt.value).toContain(scope.confirmation.main);
  expect(prompt.value).toContain(scope.confirmation.head);
  expect(prompt.value).not.toContain("Yes, resume");
  f.turns.final(prompt.value);
  const turn = f.turns.user(text);
  const confirmation = { ...scope, action: "confirm", receipt: { ...caller, selectionId: crypto.randomUUID() } } as const;
  expect((await managedPickup(f.home, caller, ordinary).authority.read(confirmation, signal)).ok).toBeFalse();
  let authorized = true;
  const approved = managedPickup(f.home, caller, { ...ordinary, async firstStart(evidence) {
    return authorized && evidence.turn === turn && evidence.scope.firstStart?.step === step
      ? { ok: true, value: true } : { ok: false, reason: "revoked" };
  } });
  expect((await approved.authority.read(confirmation, signal)).ok).toBeTrue();
  expect((await approved.authority.read({ ...confirmation,
    firstStart: { step: step === "sync" ? "start" : "sync", prior: "3" } }, signal)).ok).toBeFalse();
  authorized = false;
  expect((await approved.authority.read(confirmation, signal)).ok).toBeFalse();
});

async function ask(f: Awaited<ReturnType<typeof handoffFixture>>, scope: Scope) {
  const preview = managedPreview(f.home, f.stageB);
  f.turns.user(scope.request.trim());
  expect((await preview.authority.authorize(active(scope), signal)).ok).toBeFalse();
  const question = preview.question();
  if (!question.ok) throw Error(question.reason);
  f.turns.final(question.value);
}

function reply(f: Awaited<ReturnType<typeof handoffFixture>>, answer: string) {
  const { independent, turn, revoke } = f.answer(answer);
  const approvals: ClaudeApprovals = {
    async pickup() { throw Error("unexpected pickup"); },
    handoff: (scope, _, cancel) => independent.authorize(scope, cancel),
  };
  const authority = managedHandoff(f.home, f.stageB, approvals);
  return { turn, revoke, check: (scope: Scope) => authority.authorize(scope, signal) };
}

test("fresh captures across note and send preserve exact live scope, native turns and revocable approval", async () => {
  const f = await handoffFixture(tree, "files");
  await ask(f, f.local);
  const note = reply(f, "Yes, write the local note");
  const write = active(f.local);
  expect(await note.check(write)).toMatchObject({ ok: true, value: { scope: write, turn: note.turn } });
  expect((await note.check(active(write))).ok).toBeFalse();
  f.turns.final("Note saved.");
  const publish = active(f.publish(note.turn));
  await ask(f, publish);
  const send = reply(f, "Yes, publish and hand off");
  for (const change of [{ note: "other" }, { selectionId: f.local.selectionId }, { caller: { ...publish.caller, pid: 9 } },
    { noteTurn: send.turn }, { head: "a".repeat(40) }]) expect((await send.check({ ...publish, ...change })).ok).toBeFalse();
  expect(await send.check(publish)).toMatchObject({ ok: true, value: { scope: publish, turn: send.turn } });
  send.revoke();
  expect((await send.check(publish)).ok).toBeFalse();
});

test.each(["publish", "reconcile"] as const)("joined %s retains board evidence across separate active invocations", async action => {
  const f = await handoffFixture(tree, "joined");
  const scope = active(f.joined(action));
  if (!("board" in scope)) throw Error("expected joined scope");
  await ask(f, scope);
  const answer = reply(f, action === "publish" ? "Yes, publish and hand off" : "Yes, reconcile and hand off");
  const { board } = scope;
  for (const change of [{ selectionId: crypto.randomUUID() }, { operation: { ...board.operation, phaseVersion: "f".repeat(40) } }])
    expect((await answer.check({ ...scope, board: { ...board, ...change } })).ok).toBeFalse();
  expect(await answer.check(scope)).toMatchObject({ ok: true, value: { scope, turn: answer.turn } });
  f.turns.final("Done.");
  f.turns.user("Yes, publish and hand off");
  expect((await answer.check(scope)).ok).toBeFalse();
});

async function interrupted(docs: "main" | "branch" = "main") {
  const f = await handoffFixture(tree, "files", docs);
  await ask(f, f.local);
  const local = reply(f, "Yes, write the local note");
  expect((await local.check(active(f.local))).ok).toBeTrue();
  f.turns.final("Note ready.");
  const original = f.publish(local.turn);
  await ask(f, original);
  const initial = reply(f, "Yes, publish and hand off");
  expect((await initial.check(active(original))).ok).toBeTrue();
  f.turns.final("Publication interrupted.");
  const retry = { ...attempt(original, initial.turn), fingerprint: "a".repeat(64) };
  return { f, original, retry };
}

test("retry rechecks the separate note and original publication and requires an independent new answer", async () => {
  const { f, original, retry } = await interrupted();
  const next = { ...original, retry };
  await ask(f, next);
  const send = reply(f, "Yes, retry and hand off");
  const scope = active(next);
  expect((await send.check(scope)).ok).toBeTrue();
  expect((await send.check(active({ ...next, retry: { ...retry, fingerprint: "b".repeat(64) } }))).ok).toBeFalse();
  send.revoke();
  expect((await send.check(scope)).ok).toBeFalse();
});

test("ordinary send text cannot confirm a retry or replace its prior evidence", async () => {
  const { f, original, retry } = await interrupted();
  const next = { ...original, retry };
  const preview = managedPreview(f.home, f.stageB);
  f.turns.user(next.request.trim());
  for (const delta of [{ turn: original.noteTurn }, { digest: "f".repeat(64) }, { fingerprint: "" }]) {
    await preview.authority.authorize(active({ ...next, retry: { ...retry, ...delta } }), signal);
    expect(preview.question().ok).toBeFalse();
  }
  await preview.authority.authorize(active(next), signal);
  const prompt = preview.question();
  if (!prompt.ok) throw Error(prompt.reason);
  expect(prompt.value).toContain("Yes, retry and hand off");
  expect(prompt.value).not.toContain("Yes, publish and hand off");
  f.turns.final(prompt.value);
  expect((await reply(f, "Yes, publish and hand off").check(active(next))).ok).toBeFalse();
});

test("the managed retry leaves branch-mode approvals unchanged", async () => {
  const { f, original, retry } = await interrupted("branch");
  const preview = managedPreview(f.home, f.stageB);
  f.turns.user(original.request.trim());
  await preview.authority.authorize(active({ ...original, retry }), signal);
  expect(preview.question().ok).toBeFalse();
});

test("a stored attempt cannot replace the exact first publication question and human reply", async () => {
  const { f, original, retry } = await interrupted();
  f.turns.user(original.request.trim());
  const text = readFileSync(f.file, "utf8");
  const question = text.replace("Publish the file note on origin/main.", "Do something else.");
  const rejected = text.replace('"content":"Yes, publish and hand off"', '"content":"No"');
  for (const changed of [question, rejected]) {
    expect(changed).not.toBe(text);
    writeFileSync(f.file, changed);
    const preview = managedPreview(f.home, f.stageB);
    await preview.authority.authorize(active({ ...original, retry }), signal);
    expect(preview.question().ok).toBeFalse();
  }
});

test("independent approval cannot replace an exact typed response", async () => {
  const f = await handoffFixture(tree, "files");
  await ask(f, f.local);
  expect((await reply(f, "No").check(active(f.local))).ok).toBeFalse();
});

test.each(["files", "joined"] as const)("one scoped %s handoff retains independent controller verification", async plan => {
  const f = await handoffFixture(tree, plan);
  const turn = f.turns.user(f.local.request.trim());
  let authorized = true;
  const controller: ClaudeApprovals = {
    async pickup() { throw Error("unexpected pickup"); },
    async handoff(scope, stageB) {
      return { ok: true, value: { scope, stageB, turn, approved: authorized, unanswered: false } };
    },
  };
  const check = (scope: Scope) => managedHandoff(f.home, f.stageB, controller).authorize(active(scope), signal);
  if (plan === "files") {
    expect((await check(f.local)).ok).toBeTrue();
    expect((await check(f.publish("unrelated"))).ok).toBeFalse();
  }
  const operation = plan === "files" ? f.publish(turn) : f.joined("publish");
  expect((await check(operation)).ok).toBeTrue();
  authorized = false;
  expect((await check(operation)).ok).toBeFalse();
});
