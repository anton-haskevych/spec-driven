import assert from "node:assert/strict";
import { gitAt } from "../core/git";
import { questionDocPath, validateRecordDoc } from "../plan/kinds";
import { askPlan } from "../questions/plans";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { TestRepo } from "./git-repo";
import { confirm, setup, type Fixture } from "./question-coordination";
import { joinedDocs, phaseDoc } from "./record-factories";

const first = questionDocPath("alpha", "q1");
const second = questionDocPath("alpha", "q2");
const open = ["ask", "alpha", "1", "Which copy?"];
const reply = ["reply", "question"];

export async function interruptedQuestion(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const opened = await f.start(open);
  assert(opened.ok && opened.value.kind === "landed");
  const version = f.version(first);
  const argv = ["answer", "alpha", "q1", "--if-version", version];
  await f.preview(argv);
  f.turn.answer = "Keep both";
  const before = f.tip();
  f.historyFault.unavailable = true;
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), before);
  f.historyFault.unavailable = false;
  await confirm(f, f.turn.answer);
  assert(f.trace.pages > 0);
  const prior = f.version(first);
  const next = await f.start(open);
  assert(next.ok && next.value.kind === "landed");
  const parked = f.tip();
  assert(!(await f.start(argv)).ok);
  assert(!(await f.start(["unpark", "alpha", "q2", "--if-version", version])).ok);
  const fresh = await f.preview(["unpark", "alpha", "q2"]);
  f.turn.question = fresh.replace("q2", "q1");
  f.turn.answer = "Keep both";
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), parked);
  f.turn.question = fresh;
  await confirm(f, "Keep both");
  assert.equal(f.version(first), prior);
  assert.partialDeepStrictEqual(f.doc(second), { answer: { actor: f.actor, text: "Keep both" } });
  assert.equal(f.sends.length, 4);
}

export async function competingQuestion(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const port = gitRecordPort(gitAt(f.cwd, f.runner));
  assert(port);
  const docs = joinedDocs("beta", [phaseDoc()], { layout: RECORD_LAYOUT });
  const seed = await writeRecord(port, () => ({ ops: Object.entries(docs).map(([path, doc]) => ({ op: "create", path, doc })) }),
    { validate: validateRecordDoc });
  assert.equal(seed.kind, "landed");
  const other = await writeRecord(port, askPlan({ spec: "beta", phase: "1", by: "peer", at: new Date().toISOString(),
    question: "Which copy?" }), { validate: validateRecordDoc });
  assert.equal(other.kind, "landed");
  const beta = questionDocPath("beta", "q1");
  const untouched = f.version(beta);
  const result = await f.start([...open, "Keep both"], open.join(" ") + " --recommend Keep both");
  assert(result.ok && result.value.kind === "landed" && "finalAnswer" in result.value);
  f.turn.question = result.value.finalAnswer;
  f.turn.answer = "Use the short one.";
  f.historyFault.page = open.join(" ") + " --recommend Different";
  assert(!(await f.run(reply)).ok);
  f.historyFault.page = "";
  assert(!f.doc(first).answer);
  const tip = f.tip();
  assert(!(await f.start(["answer", "q1"])).ok);
  assert(!(await f.start(["answer", "alpha", "q1"], "answer beta q1")).ok);
  assert.equal(f.tip(), tip);
  await f.preview(["answer", "alpha", "q1"]);
  f.turn.answer = "Wait.";
  assert(!(await f.run(reply)).ok);
  assert.equal(f.tip(), tip);
  await f.preview(["answer", "alpha", "q1"]);
  const prior = { ...f.turn, answer: "Keep both" };
  await f.preview(["unpark", "alpha", "1"]);
  await confirm(f, "Use the short one.");
  const sends = f.sends.length;
  Object.assign(f.turn, prior);
  assert(!(await f.run(reply)).ok);
  assert.equal(f.sends.length, sends);
  assert.equal(f.version(beta), untouched);
  assert.equal(f.doc(first).answer.text, "Use the short one.");
}

export async function lostOpening(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  f.fault.at = 1;
  f.fault.lost = true;
  const result = await f.start(open);
  assert(!result.ok && result.status === "reconcile", JSON.stringify(result));
  const landed = f.tip();
  assert(!f.doc(first).answer);
  assert(!(await f.run(open)).ok);
  assert.equal(f.tip(), landed);
  assert.equal(f.sends.length, 1);
  const listing = await f.start(["question", "list", "alpha", "--json"]);
  assert(listing.ok && listing.value.kind === "questions" && listing.value.questions.length === 1);
  await f.preview(["unpark", "alpha", "q1", "--if-version", f.version(first)]);
  await confirm(f, "Use both.");
  assert.equal(f.sends.length, 2);
}
