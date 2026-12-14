import { cardEdits } from "./card-edits";
import assert from "node:assert/strict";
import { hostname } from "node:os";
import { basename } from "node:path";
import { parkedPhases } from "../board/parked";
import { resolveSpec } from "../core/spec-folders";
import { stateSourceFor } from "../plan/state-source";
import { readRecordSnapshot } from "../record/view";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { gitAt } from "../core/git";
import { phaseDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { sessionDocPath } from "../sessions/session-doc";
import type { boardCommands } from "./board-command-fixture";
import type { TestRepo } from "./git-repo";
import { questionHistory } from "./question-history";
import { cardDoc, phaseDoc, sessionDoc, sourceDoc, task } from "./record-factories";

export type Fixture = ReturnType<typeof boardCommands> & { seed(): Promise<{ tip: string }> };
const first = questionDocPath("alpha", "q1");
const card = cardDocPath("c96");
const origin = sourceDocPath("c96", "a");
const padded = "  Keep both.\r\n ";
const reply = ["reply", "question"];
const ask = ["park", "alpha", "1", "Which copy?"];

export async function setup(f: Fixture) {
  await f.seed();
  const actor = { ref: f.own, host: hostname() };
  const stamp = sessionDocPath(f.own);
  const port = gitRecordPort(gitAt(f.cwd, f.runner));
  assert(port);
  const session = sessionDoc({ ...actor, tree: basename(f.cwd), branch: "main", who: "spec-tests", spec: "alpha", planVersion: 1 });
  const gate = task({ id: "2.1", gate: true, text: "Gate: design approval" });
  const seed = await writeRecord(port, () => ({ ops: [
    { op: "create", path: stamp, doc: session },
    { op: "create", path: card, doc: cardDoc() },
    { op: "create", path: origin, doc: sourceDoc({ quote: padded }) },
    { op: "replace", path: phaseDocPath("alpha", "2"), doc: phaseDoc({ id: "2", gate: "design", tasks: [gate] }) },
  ] }), { validate: validateRecordDoc });
  assert.equal(seed.kind, "landed", JSON.stringify(seed));
  f.sends.length = 0;
  const { readers, trace, fault } = questionHistory(f);
  const run = (argv: string[]) => runCoordinationRequest(argv, readers);
  const version = (path: string) => f.remote("rev-parse", f.tip() + ":" + path);
  const doc = (path: string) => JSON.parse(f.remote("show", f.tip() + ":" + path));
  const parks = () => {
    const view = readRecordSnapshot(port, f.tip());
    const spec = resolveSpec(f.cwd, "alpha");
    assert(view.ok && typeof spec !== "string");
    const state = stateSourceFor(view.value)(spec);
    const states = new Map([["alpha", state]]);
    return [...parkedPhases({ states, workspaces: [] }).values()].map(row => row.phase);
  };
  const start = (argv: string[], request = argv.join(" ")) => {
    Object.assign(f.turn, { id: crypto.randomUUID(), request, question: "", answer: "" });
    return run(argv);
  };
  async function preview(argv: string[], request?: string) {
    const before = f.tip();
    const result = await start(argv, request);
    assert(result.ok && result.value.kind === "question", JSON.stringify(result));
    assert.equal(f.tip(), before);
    f.turn.question = result.value.finalAnswer;
    return f.turn.question;
  }
  return { ...f, readers, actor, stamp, trace, historyFault: fault, run, version, doc, start, preview, parks };
}

type Board = Awaited<ReturnType<typeof setup>>;

export async function confirm(f: Board, answer: string, channel = "question") {
  f.turn.answer = answer;
  const before = f.tip();
  const result = await f.run(["reply", channel]);
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  assert.equal(result.value.sha, f.tip());
  assert.equal(f.remote("rev-parse", f.tip() + "^"), before);
  assert.partialDeepStrictEqual(f.doc(f.stamp), { ...f.actor, mode: "execute", spec: "alpha" });
  assert.equal(f.trace.opens, f.trace.closes);
  assert.deepEqual(f.queue(), []);
}

async function park(f: Board, id: string) {
  const opened = await f.start(ask);
  assert(opened.ok && opened.value.kind === "landed", JSON.stringify(opened));
  const tip = f.tip();
  const result = await f.start(["question", "list", "alpha", "--json"]);
  assert(result.ok && result.value.kind === "questions", JSON.stringify(result));
  assert.equal(f.tip(), tip);
  assert.equal(result.value.questions.length, 1);
  const version = f.version(questionDocPath("alpha", id));
  assert.partialDeepStrictEqual(result.value.questions[0], { id, version, askedBySession: f.actor });
  return version;
}

export async function exactQuestion(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const base = f.tip();
  const result = await f.start(ask);
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  assert.equal(f.sends.length, 1);
  assert.equal(f.remote("rev-parse", f.tip() + "^"), base);
  assert.partialDeepStrictEqual(f.doc(first), { askedBySession: f.actor, question: "Which copy?" });
  assert(!f.doc(first).answer);
  assert.deepEqual(f.parks(), ["1"]);
  assert("finalAnswer" in result.value && typeof result.value.finalAnswer === "string");
  f.turn.question = result.value.finalAnswer;
  assert.match(f.turn.question, /Which copy\?/);
  assert.doesNotMatch(f.turn.question, /[a-f0-9]{16}|reply exactly/i);
  const history = await f.readers.board.history?.(["fixture"]);
  assert(history);
  try {
    const response = await history.request("thread/turns/list", { threadId: f.own.id });
    assert(response.ok);
    assert.deepEqual(response.value, { data: [{ id: f.turn.id, status: "completed" }], nextCursor: null });
  } finally { history.close(); }
  assert.deepEqual([...f.selections], [f.turn.id]);
  assert.deepEqual(f.replyReads, []);
  const parked = f.tip();
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), parked);
  assert.deepEqual(f.parks(), ["1"]);
  await confirm(f, "Keep both");
  assert.deepEqual([...f.selections], [f.turn.id, f.turn.id + "-reply"]);
  assert.deepEqual([...new Set(f.replyReads)], [f.turn.id + "-reply"]);
  assert.deepEqual(f.parks(), []);
  assert.partialDeepStrictEqual(f.doc(first), { askedBySession: f.actor, answer: { actor: f.actor, text: "Keep both", by: "spec-tests" } });
  assert(!(await f.run(reply)).ok);
  assert(!(await f.run(ask)).ok);
  assert.equal(f.sends.length, 2);
}

export async function refusedHistory(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const version = await park(f, "q1");
  const before = f.tip();
  const sends = f.sends.length;
  const argv = ["answer", "alpha", "q1", "--if-version", version];
  const fault = f.historyFault;
  for (const change of [
    { root: "answer alpha q1" }, { page: "answer alpha 1" }, { page: "answer alpha q2 --if-version " + version },
    { wrongMessage: true }, { missingRestart: true }, { attention: "waitingOnApproval" }, { attention: "waitingOnUserInput" },
  ]) {
    await f.preview(argv);
    f.turn.answer = "Keep both";
    const { pages, roots, opens } = f.trace;
    const original = { ...fault };
    Object.assign(fault, change);
    const result = await f.run(reply);
    assert(!result.ok && result.status === "reconcile", JSON.stringify(result));
    assert.equal(f.trace.opens, opens + 1);
    assert.equal(f.trace.closes, f.trace.opens);
    if (change.page) assert.equal(f.trace.pages, pages + 1);
    if (change.root || change.wrongMessage) assert(f.trace.roots >= roots + 2);
    Object.assign(fault, original);
    assert.equal(f.tip(), before);
    assert.equal(f.sends.length, sends);
    assert.deepEqual(f.queue(), []);
  }
  await f.preview(argv);
  f.turn.answer = "Keep both";
  f.env.CODEX_THREAD_ID = "other-editor";
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), before);
  assert.equal(f.sends.length, sends);
}

export async function gateQuestion(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const args = ["ask", "alpha", "2", "Proceed?", "Review first"];
  assert(!(await f.start(args, "ask alpha 2")).ok);
  assert(!(await f.start(args, "ask alpha 2 Proceed? --recommend Skip")).ok);
  const result = await f.start(args, "ask alpha 2 Proceed? --recommend Review first");
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  assert.equal(f.sends.length, 1);
  const before = f.tip();
  assert(!(await f.start(["answer", "alpha", "q1"])).ok);
  const prompt = await f.preview(["unpark", "alpha", "2"]);
  assert.match(prompt, /Gate: design approval/);
  assert.doesNotMatch(prompt, /[a-f0-9]{16}/);
  f.turn.answer = "Review first";
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), before);
  assert.partialDeepStrictEqual(f.doc(first), { kind: "gate", about: "alpha#2:2.1", askedBySession: f.actor, recommend: "Review first" });
  assert(!f.doc(first).answer);
  assert.equal(f.doc(phaseDocPath("alpha", "2")).tasks[0].done, false);
  assert.deepEqual(f.parks(), ["2"]);
  const independent = await f.start(ask);
  assert(independent.ok && independent.value.kind === "landed");
  assert.deepEqual(f.parks(), ["1", "2"]);
  assert("finalAnswer" in independent.value);
  f.turn.question = independent.value.finalAnswer;
  await confirm(f, "Use the original.");
  assert.deepEqual(f.parks(), ["2"]);
  assert(!f.doc(first).answer);
}

export async function cardHistory(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const original = f.version(origin);
  const mention = await cardEdits(f);
  const pin = await park(f, "q1");
  await f.preview(["answer", "alpha", "q1", "--if-version", pin]);
  await confirm(f, "Keep both");
  const history = [first, card, origin, mention, sourceDocPath("c96", "c")];
  const versions = history.map(f.version);
  await f.preview(["update", "alpha", "edit", "1.1", "Check both", "--from", "1"], "update alpha");
  f.turn.answer = "Yes, update this plan";
  const changed = await f.run(["reply", "board"]);
  assert(!changed.ok && changed.status === "pending-end", JSON.stringify(changed));
  assert.deepEqual(changed.published, { change: "landed", board: f.tip() });
  assert.partialDeepStrictEqual(f.doc(f.stamp), { ...f.actor, mode: "execute", planVersion: 2 });
  assert.equal(f.doc(phaseDocPath("alpha", "1")).tasks[0].text, "Check both");
  assert.equal(f.doc(specDocPath("alpha")).planVersion, 2);
  assert.deepEqual(history.map(f.version), versions);
  assert.equal(f.version(origin), original);
  assert.equal(f.doc(origin).quote, padded);
  const all = await f.start(["question", "list", "alpha", "--all", "--json"]);
  assert(all.ok && all.value.kind === "questions", JSON.stringify(all));
  assert.partialDeepStrictEqual(all.value.questions[0], { ...f.doc(first), version: f.version(first) });
}

export async function lostQuestion(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  await park(f, "q1");
  await f.preview(["answer", "alpha", "q1"]);
  f.turn.answer = "Keep both";
  f.fault.at = f.sends.length + 1;
  f.fault.lost = true;
  const result = await f.run(reply);
  assert(!result.ok && result.status === "reconcile", JSON.stringify(result));
  const landed = f.tip();
  assert.partialDeepStrictEqual(f.doc(first), { answer: { actor: f.actor, text: "Keep both" } });
  assert.equal(f.doc(f.stamp).mode, "execute");
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), landed);
  assert.equal(f.sends.length, f.fault.at);
  assert.deepEqual(f.queue(), []);
}
