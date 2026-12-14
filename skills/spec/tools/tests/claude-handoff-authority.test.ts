import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { claudeHandoffAuthority } from "../runtime/claude/handoff-authority";
import { handoffFixture } from "./claude-handoff-authority-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("claude-handoff-"); });
afterEach(() => tree.cleanup());

const send = "Yes, publish and hand off";
async function fileHandoff(docs: "main" | "branch" = "main") {
  const f = await handoffFixture(tree, "files", docs);
  f.turns.final(await f.ask(f.local));
  const local = f.answer("Yes, write the local note");
  expect((await local.verify(f.local)).ok).toBeTrue();
  f.turns.final("Local note ready.");
  const scope = f.publish(local.turn);
  const question = await f.ask(scope);
  f.turns.final(question);
  return { ...f, scope, question };
}

test.each(["main", "branch"] as const)("separate local note and publication approvals, docs on %s", async docs => {
  const f = await fileHandoff(docs);
  const { scope, question } = f;
  for (const token of [scope.destination.docs, scope.destination.branch, scope.path, JSON.stringify(scope.note),
    scope.history.commits[0]!.sha, scope.head, "src/checkout.ts", scope.destination.originKey]) expect(question).toContain(token);
  expect(question.includes("end registration")).toBe(docs === "main");
  expect(question).not.toContain(scope.receipt.nonce);
  const reply = f.answer(send);
  const result = await reply.verify(scope);
  expect(result.ok).toBeTrue();
  f.turns.tool();
  expect(await reply.verify(scope)).toEqual(result);
  reply.revoke();
  expect((await reply.verify(scope)).ok).toBeFalse();
});

test("joined handoff consent separates the published task commit from the commits being sent", async () => {
  const f = await handoffFixture(tree, "joined");
  const initial = f.joined("publish");
  const published = "8".repeat(40);
  const scope = { ...initial, history: { ...initial.history, published } };
  const question = await f.ask(scope);
  for (const part of [published, scope.head, "Send only these new commits.", "src/checkout.ts"]) expect(question).toContain(part);
  expect(question).not.toContain("No feature commits will be sent.");
  for (const prefix of [scope.confirmation.head, scope.head, "wrong"]) {
    expect((await f.preview({ ...scope, history: { ...scope.history, published: prefix } })).ok).toBeFalse();
  }
  f.turns.final(question);
  const reply = f.answer(send);
  expect((await reply.verify(initial)).ok).toBeFalse();
  expect((await reply.verify({ ...scope, history: { ...scope.history, published: "9".repeat(40) } })).ok).toBeFalse();
  expect((await reply.verify(scope)).ok).toBeTrue();
});

test.each(["publish", "reconcile"] as const)("joined %s pins the operation, actor and recovery", async action => {
  const f = await handoffFixture(tree, "joined");
  const scope = f.joined(action);
  const question = await f.ask(scope);
  const featureRetry = { base: "a".repeat(40), turn: crypto.randomUUID(), digest: "b".repeat(64), fingerprint: "c".repeat(64) };
  expect((await f.preview({ ...scope, featureRetry })).ok).toBeFalse();
  expect(question).toContain(scope.history.board);
  expect(question).toContain(scope.path);
  expect(question).toContain(action === "publish" ? scope.board.operation.phaseVersion : "without resending");
  f.turns.final(question);
  const reply = f.answer(action === "publish" ? send : "Yes, reconcile and hand off");
  expect((await reply.verify(scope)).ok).toBeTrue();
  const { board } = scope;
  const { operation, recovery } = board;
  const check = async (delta: Partial<typeof board>) =>
    expect((await claudeHandoffAuthority(reply.independent, f.home).authorize({ ...scope, board: { ...board, ...delta } },
      new AbortController().signal)).ok).toBeFalse();
  await check({ operation: { ...operation, phaseVersion: "7".repeat(40) } });
  await check({ operation: { ...operation, note: "changed" } });
  await check({ holder: { ...board.holder, host: "other" } });
  await check({ operation: { ...operation, expected: { ...operation.expected, remote: { ...operation.expected.remote, sha: "3".repeat(40) } } } });
  if (recovery) await check({ recovery: { ...recovery, n: 2 } });
});

test("a changed proposal cannot inherit an answer even with an approving external authority", async () => {
  const f = await fileHandoff();
  const { scope } = f;
  const { history, destination } = scope;
  const reply = f.answer(send);
  for (const delta of [
    { request: "handoff checkout 4" }, { note: scope.note + "more" }, { noteTurn: crypto.randomUUID() },
    { path: "other" }, { selectionId: "different" }, { orientation: "f".repeat(64) },
    { receipt: { ...scope.receipt, nonce: "changed" } }, { confirmation: { ...scope.confirmation, plan: "joined" as const } },
    { history: { ...history, main: "2".repeat(40) } }, { history: { ...history, board: "3".repeat(40) } },
    { history: { ...history, commits: [{ sha: scope.head, files: [scope.path] }] } },
    { history: { ...history, commits: [{ sha: f.local.head, files: ["hidden.ts"] }, history.commits[1]!] } },
    { history: { ...history, progress: { phase: "file", overview: "overview", revisions: ["new"] } } },
    { destination: { ...destination, originKey: "different" } }, { destination: { ...destination, branch: "other" } },
    { destination: { ...destination, docs: "other" } }, { destination: { ...destination, endRegistration: false } },
  ]) expect((await reply.verify({ ...scope, ...delta })).ok).toBeFalse();
  expect((await reply.verify(scope)).ok).toBeTrue();
});

test.each(["wrong answer", "SDK", "meta", "sidechain", "steered", "fork", "partial", "changed pickup", "changed note",
  "other question", "different file", "cancel"])("refuses %s transcript evidence", async change => {
  const f = await fileHandoff();
  const extra = change === "SDK" ? { promptSource: "sdk", turnOrigin: "sdk" } : change === "meta" ? { isMeta: true }
    : change === "sidechain" ? { isSidechain: true } : change === "fork" ? { parentUuid: null } : {};
  const reply = f.answer(change === "wrong answer" ? send + " and merge" : send, extra);
  if (change === "steered") { f.turns.final("OK"); f.turns.user("Stop"); }
  if (change === "partial") appendFileSync(f.file, "{");
  const original = readFileSync(f.file, "utf8");
  if (change === "changed pickup") writeFileSync(f.file, original.replace("Yes, resume", "No, wait"));
  if (change === "changed note") writeFileSync(f.file, original.replace("Write only", "Ignore"));
  if (change === "other question") writeFileSync(f.file, original.replace("Publish to origin", "Do something else on"));
  if (change === "different file") { renameSync(f.file, f.file + ".old"); writeFileSync(f.file, original); }
  const result = await reply.verify(f.scope, change === "cancel" ? AbortSignal.abort() : undefined);
  expect(result.ok).toBeFalse();
  expect(JSON.stringify(result)).not.toContain("checkout");
});

test("scripted typed input cannot supply independent authority or the wrong turn", async () => {
  const f = await fileHandoff();
  const { independent } = f.answer(send);
  const signal = new AbortController().signal;
  const deny = claudeHandoffAuthority({ ...independent, async authorize() { return { ok: false, reason: "denied" }; } }, f.home);
  expect((await deny.authorize(f.scope, signal)).ok).toBeFalse();
  const other = claudeHandoffAuthority({ ...independent, async authorize(scope, signal) {
    const prior = await independent.authorize(scope, signal);
    if (!prior.ok) return prior;
    return { ok: true, value: { ...prior.value, turn: crypto.randomUUID() } };
  } }, f.home);
  expect((await other.authorize(f.scope, signal)).ok).toBeFalse();
});

test("a replayed question for the same scope cannot authorize a later request", async () => {
  const f = await fileHandoff();
  f.turns.user("No");
  f.turns.final("Stopped.");
  f.turns.user(f.scope.request.trim());
  f.turns.final(f.question);
  expect((await f.answer(send).verify(f.scope)).ok).toBeFalse();
});

test.each([{ turnPromptId: crypto.randomUUID() }, { isMeta: true }, { isVisibleInTranscriptOnly: true }])(
  "an assistant row with conflicting native metadata cannot ask for publication (%j)", async extra => {
    const f = await handoffFixture(tree, "joined");
    const scope = f.joined("publish");
    f.turns.final(await f.ask(scope), "end_turn", extra);
    expect((await f.answer(send).verify(scope)).ok).toBeFalse();
  });

test("a typed handoff request must match the explicit phase before a question is available", async () => {
  const f = await handoffFixture(tree, "files");
  f.turns.user("handoff checkout phase 3");
  expect((await f.preview(f.local)).ok).toBeFalse();
  expect((await f.preview({ ...f.local, request: "handoff checkout phase 3" })).ok).toBeFalse();
});

test("file progress must still match the exact revisions in the original publication question", async () => {
  const f = await handoffFixture(tree, "files");
  f.turns.final(await f.ask(f.local));
  const local = f.answer("Yes, write the local note");
  expect((await local.verify(f.local)).ok).toBeTrue();
  f.turns.final("Ready.");
  const publication = f.publish(local.turn);
  const phase = "docs/specs/checkout/phases/phase-4.md", overview = "docs/specs/checkout/progress.md";
  const progress = { phase, overview, revisions: ["a".repeat(64)] };
  const commits = [{ sha: "1".repeat(40), files: [phase, overview] }, ...publication.history.commits];
  const scope = { ...publication, history: { ...publication.history, progress, commits } };
  const question = await f.ask(scope);
  expect(question).toContain(phase);
  expect(question).toContain(overview);
  f.turns.final(question);
  const reply = f.answer(send);
  progress.revisions[0] = "b".repeat(64);
  expect((await reply.verify(scope)).ok).toBeFalse();
  progress.revisions[0] = "a".repeat(64);
  expect((await reply.verify(scope)).ok).toBeTrue();
});
