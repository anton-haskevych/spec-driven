import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import { writeManagedQuestion } from "../commands/managed-questions";
import { questionDocPath, specDocPath } from "../plan/kinds";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { boardDecisionPrompt, readConfirmedAnswer, type BoardDecisionScope } from "../runtime/codex/board-decision";
import { checkReceipts, type PlanningReads } from "../runtime/codex/planning-decisions-native";
import { planningAuthor } from "./codex-planning-fixture";
import { fakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, joinedFiles, withSettings } from "./tree";

function fixture(gate = true, projectDir = "/project") {
  const native = planningAuthor(projectDir, projectDir);
  const actor = { ref: structuredClone(native.scope.author), host: hostname() };
  const by = "spec-tests";
  const phase = phaseDoc({ tasks: [task({ text: gate ? "Gate: approve the design" : "Implement design", gate })] });
  const docs = joinedDocs("alpha", [phase], { owner: by, layout: RECORD_LAYOUT });
  const question = { ...questionDoc({
    kind: gate ? "gate" : "question", about: gate ? "alpha#1:1.1" : "alpha#1",
    question: "Keep the original colors?", recommend: "Keep the green.",
  }), extension: 42 };
  const target = {
    spec: "alpha", phase: "1", id: "q1", action: gate ? "answer" : "unpark", generation: crypto.randomUUID(),
    specVersion: blobVersion(serializeDoc(docs[specDocPath("alpha")])), phaseVersion: blobVersion(serializeDoc(phase)),
    questionVersion: blobVersion(serializeDoc(question)),
  } as const;
  const scope: BoardDecisionScope = {
    projectDir, target, actor, by, questionTurn: "initial", phaseBlob: serializeDoc(phase), questionBlob: serializeDoc(question),
  };
  const prompt = boardDecisionPrompt(scope);
  if (!prompt.ok) throw Error(prompt.reason);
  const { binding, question: message } = prompt.value;
  const receipt = { turn: "decision", binding, userText: gate ? "I approve this gate." : "Keep green, drop blue." };
  native.questions.set(scope.questionTurn, message);
  native.turns[0]!.status = "completed";
  native.turns.unshift({ id: receipt.turn, status: "inProgress" });
  native.messages.set(receipt.turn, receipt.userText);
  return { scope, native, receipt, message, question, docs, phase, read: () => readConfirmedAnswer(native, scope, receipt) };
}

test("a gate shows the pinned task, question and recommendation and records only the user's explicit approval", async () => {
  const { message, scope, receipt, read } = fixture();
  expect(message).toContain("Gate: approve the design");
  expect(message).toContain("Keep the original colors?");
  expect(message).toContain("Keep the green.");
  expect(message).not.toMatch(/[0-9a-f]{16}/);
  const { target, actor, by } = scope;
  expect(await read()).toEqual({ ok: true, value: { target, actor, by, kind: "approval", text: receipt.userText } });
});

function selectedReply() {
  const { native, receipt, scope, message } = fixture();
  const { turn, userText } = receipt;
  const skill = { type: "skill", name: "spec-driven:spec", path: "/candidate/skills/spec/SKILL.md" } as const;
  const proof = { turnId: turn, messageId: "input", skill, text: userText };
  const text = { type: "text", text: userText };
  const input = { id: "input", type: "userMessage", content: [text, { ...skill }] };
  const current = { id: turn, status: "inProgress", items: [structuredClone(input)] };
  let reads = 0;
  const live = { onRecheck() {} };
  const rpc: PlanningReads = { async request(method, params) {
    if (method === "thread/read" && params.includeTurns) {
      return { ok: true, value: { thread: { ...native.author.thread, turns: [current] } } };
    }
    if (method !== "thread/items/list" || params.turnId !== turn) return native.request(method, params);
    if (++reads === 2) live.onRecheck();
    return { ok: true, value: { data: [{ turnId: turn, item: input }], nextCursor: null } };
  } };
  const author = { author: scope.actor.ref, cwd: scope.projectDir };
  const decisions = [{ questionTurn: scope.questionTurn, turn, question: message, reply: userText }];
  const run = () => checkReceipts(rpc, author, decisions, proof);
  return { run, input, current, skill, live, rpc, receipt, scope, author, decisions };
}

test("ordinary planning and board reads never accept an unbound skill beside the user's text", async () => {
  const { rpc, author, decisions, scope, receipt, run } = selectedReply();
  await run();
  await expect(checkReceipts(rpc, author, decisions)).rejects.toThrow();
  expect((await readConfirmedAnswer(rpc, scope, receipt)).ok).toBeFalse();
});

test.each(["changed turn", "changed message", "changed skill", "extra text", "extra skill", "missing skill",
  "different thread text", "spans", "replaced input", "second message", "instruction", "question"])(
  "a selected board reply refuses %s", async fault => {
    const { run, current, input, skill, live, receipt } = selectedReply();
    if (fault === "changed turn") current.id = "replacement";
    if (fault === "changed message") input.id = "replacement";
    if (fault === "changed skill") Object.assign(input.content[1]!, { path: "/another/skills/spec/SKILL.md" });
    if (fault === "extra text") input.content.push({ type: "text", text: "Wait!" });
    if (fault === "extra skill") input.content.push(skill);
    if (fault === "missing skill") input.content.pop();
    if (fault === "different thread text") Object.assign(current.items[0]!.content[0]!, { text: "Don't approve." });
    if (fault === "spans") Object.assign(input.content[0]!, { textElements: [{ start: 0 }] });
    if (fault === "replaced input") live.onRecheck = () => { input.id = "replaced"; };
    if (fault === "second message") current.items.push(input);
    if (fault === "instruction") Object.assign(input.content[0]!, { text: "Please send " + receipt.userText });
    if (fault === "question") Object.assign(input.content[0]!, { text: receipt.userText + "?" });
    await expect(run()).rejects.toThrow();
  },
);

test("a verified reply can unpark a managed question without changing the user's words", async () => {
  const tree = createTree("board-reply-");
  try {
    const { scope, phase, docs, question, read, native, receipt } = fixture(false, tree.root);
    const { actor, by, target } = scope;
    withSettings(tree);
    joinedFiles(tree, [phase]);
    const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
    const path = questionDocPath("alpha", "q1");
    const tip = seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...docs, [path]: question });
    const send = () => writeManagedQuestion(tree.root, target, {
      ...checkout, env: { CODEX_THREAD_ID: actor.ref.id }, now: () => new Date("2026-12-11T12:00:00Z"),
      boardSession: { own: actor.ref, sources: [actor.ref.source], verifyLease: () => ({ ok: true, value: true }) },
      readConfirmedAnswer: read,
    });
    native.messages.set(receipt.turn, "Wait.");
    expect((await send()).ok).toBeFalse();
    expect(checkout.record.tip).toBe(tip);
    native.messages.set(receipt.turn, receipt.userText);
    expect(await send()).toMatchObject({ ok: true, value: { kind: "landed" } });
    expect(docOf(checkout.record, path)).toMatchObject({ ...question, answer: { actor, by, text: "Keep green, drop blue." } });
    expect((await send()).ok).toBeFalse();
  } finally { tree.cleanup(); }
});

test.each(["yes", "Approve", "Answer", "no", "qualified", "whitespace", "Wait.", "empty", "multiline", "altered"])(
  "matching history and caller text are insufficient for %s", async (fault) => {
    const gate = !["Wait.", "empty", "multiline", "altered"].includes(fault);
    const { native, receipt, read } = fixture(gate);
    const text = receipt.userText;
    receipt.userText = fault;
    if (fault === "qualified") receipt.userText = text + " but wait";
    if (fault === "whitespace") receipt.userText = " " + text;
    if (fault === "empty") receipt.userText = "";
    if (fault === "multiline") receipt.userText = text + "\nWait.";
    if (fault === "altered") receipt.userText = "maybe   later";
    native.messages.set(receipt.turn, receipt.userText);
    expect((await read()).ok).toBeFalse();
  },
);

test.each(["project", "session", "machine", "author", "source", "generation", "spec", "phase", "id", "action",
  "specVersion", "phaseVersion", "questionVersion", "prompt turn", "question", "gate", "forgery"])(
  "a prior approval cannot transfer across a change of %s", async (change) => {
    const { scope, native, read, question, phase } = fixture();
    const { actor, target } = scope;
    if (change === "project") native.author.thread.cwd = scope.projectDir = "/other";
    if (change === "session") actor.ref.id += "-other";
    if (change === "machine") actor.host += "-other";
    if (change === "author") scope.by = "Another user";
    if (change === "source") actor.ref.source.key = "other";
    if (change === "generation") target.generation = crypto.randomUUID();
    if (change === "spec") target.spec = "other";
    if (change === "phase") target.phase = "2";
    if (change === "id") target.id = "q2";
    if (change === "action") target.action = "unpark";
    if (change === "questionVersion" || change === "specVersion" || change === "phaseVersion") target[change] = "a".repeat(40);
    if (change === "prompt turn") scope.questionTurn = native.turns[1]!.id = "different";
    if (change === "question" || change === "forgery") {
      scope.questionBlob = serializeDoc({ ...question, question: "Another question?" });
      if (change === "question") target.questionVersion = blobVersion(scope.questionBlob);
    }
    if (change === "gate") {
      scope.phaseBlob = serializeDoc({ ...phase, tasks: [task({ text: "Gate: the new design" })] });
      target.phaseVersion = blobVersion(scope.phaseBlob);
    }
    const replacement = boardDecisionPrompt(scope);
    if (replacement.ok) native.questions.set(scope.questionTurn, replacement.value.question);
    expect((await read()).ok).toBeFalse();
  },
);

test.each(["answered", "wrong task", "done", "foreign", "invalid", "not gate"])(
  "no approval prompt is generated for a question that is %s", (fault) => {
    const { scope, question, phase } = fixture();
    if (fault === "answered") question.answer = { by: scope.by, at: "then", text: "yes" };
    if (fault === "wrong task") question.about = "alpha#1:1.2";
    if (fault === "done") phase.tasks[0]!.done = true;
    if (fault === "foreign") question.about = "other#1:1.1";
    if (fault === "not gate") phase.tasks = [task()];
    scope.questionBlob = fault === "invalid" ? "{" : serializeDoc(question);
    scope.phaseBlob = serializeDoc(phase);
    scope.target.phaseVersion = blobVersion(scope.phaseBlob);
    scope.target.questionVersion = blobVersion(scope.questionBlob);
    expect(boardDecisionPrompt(scope).ok).toBeFalse();
  },
);

test.each(["same turn", "intervening", "later", "request", "agent", "fork", "cwd", "stale", "withdrawn", "mutation", "offline"])(
  "native evidence refuses %s", async (change) => {
    const { native, scope, receipt, read, message } = fixture();
    if (change === "same turn") receipt.turn = scope.questionTurn;
    if (change === "intervening") native.turns.splice(1, 0, { id: "other", status: "completed" });
    if (change === "later") native.turns.unshift({ id: "later", status: "inProgress" });
    if (change === "request") native.questions.set(scope.questionTurn, message + " Just an example.");
    if (change === "fork") native.author.thread.forkedFromId = "another";
    if (change === "cwd") native.author.thread.cwd = "/other";
    if (change === "stale") native.turns[0]!.status = "completed";
    const request = native.request;
    let replies = 0;
    native.request = async (method, params) => {
      if (change === "offline") throw Error("offline");
      if (method === "thread/items/list" && params.turnId === receipt.turn) {
        if (change === "agent") return { ok: true, value: { nextCursor: null, data: [{ turnId: receipt.turn,
          item: { id: "agent", type: "agentMessage", phase: "commentary", text: receipt.userText } }] } };
        if (change === "mutation") scope.target.id = "q2";
        if (change === "withdrawn" && ++replies === 2) native.messages.set(receipt.turn, "Wait.");
      }
      return request(method, params);
    };
    expect((await read()).ok).toBeFalse();
  },
);

test("ID replies require observed restart, bind the optional pin and cannot approve a gate", async () => {
  const { scope, native, receipt } = fixture(false);
  const { id, questionVersion: ifVersion } = scope.target;
  const replies = new Set<string>();
  for (const selector of [undefined, { id }, { id, ifVersion }]) {
    const bound = { ...scope, selector };
    const prompt = boardDecisionPrompt(bound);
    if (!prompt.ok) throw Error(prompt.reason);
    replies.add(prompt.value.binding);
    native.questions.set(scope.questionTurn, prompt.value.question);
    const userText = "Keep both";
    native.messages.set(receipt.turn, userText);
    expect((await readConfirmedAnswer(native, bound, { ...receipt, binding: prompt.value.binding, userText })).ok).toBe(!selector);
  }
  expect(replies.size).toBe(3);
  for (const selector of [{ id: "q2" }, { id, ifVersion: "a".repeat(40) }, { id, actor: "other" }])
    expect(boardDecisionPrompt({ ...scope, selector }).ok).toBeFalse();
  expect(boardDecisionPrompt({ ...fixture().scope, selector: { id } }).ok).toBeFalse();
});
