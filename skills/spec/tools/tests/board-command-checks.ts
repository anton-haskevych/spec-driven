import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { runFieldCommand } from "../runtime/codex/field-command";
import { runFieldRecovery } from "../runtime/codex/field-conflict";
import { runRecordSync } from "../runtime/codex/record-sync";
import { sessionDocPath } from "../sessions/session-doc";
import type { boardCommands } from "./board-command-fixture";
import type { TestRepo } from "./git-repo";
import { withSettings } from "./tree";

type Fixture = ReturnType<typeof boardCommands> & {
  seed(): Promise<{ tip: string }>;
};
const spec = specDocPath("alpha");
const phase = phaseDocPath("alpha", "1");
const batch = ["phase", "task", "alpha", "1", "--add", "Build", "--add", "Review"];
const doc = (f: Fixture, path: string, at = f.tip()) => JSON.parse(f.remote("show", at + ":" + path));

function propose(f: Fixture, request: string, answer: string) {
  Object.assign(f.turn, { request, answer, id: crypto.randomUUID(), question: "" });
  return (result: unknown) => {
    assert(result && typeof result === "object" && "value" in result, JSON.stringify(result));
    const value = result.value;
    assert(value && typeof value === "object" && "finalAnswer" in value && typeof value.finalAnswer === "string");
    f.turn.question = value.finalAnswer;
    assert(f.turn.question.includes(answer));
  };
}

async function previewBatch(repo: TestRepo, f: Fixture) {
  const seed = await f.seed();
  f.sends.length = 0;
  const show = propose(f, "update alpha", "Yes, update this plan");
  show(await runCoordinationRequest(batch, f.readers));
  assert(f.turn.question.includes("Build") && f.turn.question.includes("Review"));
  assert.equal(f.tip(), seed.tip);
  return () => runCoordinationRequest(["reply", "board"], f.readers);
}

export async function approvedBatch(repo: TestRepo, f: Fixture) {
  const confirm = await previewBatch(repo, f);
  const before = f.tip();
  const file = "docs/specs/alpha/phases/phase-1.md";
  const original = readFileSync(join(f.cwd, file), "utf8");
  repo.write(file, original + "Changed");
  assert(!(await confirm()).ok);
  repo.write(file, original);
  f.turn.answer = "Yes";
  assert(!(await confirm()).ok);
  assert.equal(f.sends.length, 0);
  f.turn.answer = "Yes, update this plan";
  const result = await confirm();
  assert(result.ok && result.value.kind === "board-ended", JSON.stringify(result));
  const { published, ended } = result.value;
  assert.equal(f.remote("rev-parse", ended + "^^"), before);
  assert.equal(f.remote("rev-parse", ended + "^"), published.board);
  const stamp = sessionDocPath(f.own);
  assert.equal(f.remote("diff", "--name-only", published.board, ended), stamp);
  assert.deepEqual(f.remote("diff", "--name-only", before, published.board).split("\n").sort(), [spec, phase, stamp].sort());
  assert.partialDeepStrictEqual(doc(f, stamp, published.board), { ref: f.own, planVersion: 2 });
  assert.equal(doc(f, spec).planVersion, 2);
  assert.deepEqual(doc(f, phase).tasks.slice(1).map((row: { text: string }) => row.text), ["Build", "Review"]);
  assert(!(await confirm()).ok);
  assert.equal(f.sends.length, 2);
  assert.equal(f.tip(), ended);
}

export async function interruptedEnd(repo: TestRepo, f: Fixture) {
  const confirm = await previewBatch(repo, f);
  f.fault.at = 2;
  const result = await confirm();
  assert(!result.ok && result.status === "pending-end", JSON.stringify(result));
  assert.equal(result.published.board, f.tip());
  assert(!(await confirm()).ok);
  assert.equal(doc(f, spec).planVersion, 2);
  assert.equal(f.sends.length, 2);
}

async function field(f: Fixture, argv: string[]) {
  Object.assign(f.turn, { request: argv.join(" "), id: crypto.randomUUID() });
  const result = await runCoordinationRequest(argv, f.readers);
  assert.equal(result.ok && result.value.kind, f.fault.at ? "queued" : "landed");
  assert(!(await runFieldCommand(argv, f.readers)).ok);
  assert(!f.stages.includes("reply"));
  return result;
}

export async function approvedFields(repo: TestRepo, f: Fixture) {
  await f.seed();
  f.sends.length = 0;
  f.turn.request = "status alpha";
  for (const args of [["owner", "alpha", "Pat"], ["ship", "alpha", "auto"], ["focus", "drop", "alpha"]])
    assert(!(await runCoordinationRequest(args, f.readers)).ok);
  assert.equal(f.sends.length, 0);
  for (const argv of [["focus", "add", "alpha", "must"], ["ship", "alpha", "auto"], ["spec-status", "alpha", "paused"]]) {
    const result = await field(f, argv);
    assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
    assert.equal(f.remote("rev-parse", f.tip() + "^"), result.value.sha);
    assert.partialDeepStrictEqual(doc(f, sessionDocPath(f.own), result.value.sha), { ref: f.own, who: "spec-tests" });
    assert.equal(f.remote("diff", "--name-only", result.value.sha, f.tip()), sessionDocPath(f.own));
  }
  assert.partialDeepStrictEqual(doc(f, spec), { focus: "must", ship: "auto", status: "paused", planVersion: 1 });
  assert.equal(f.sends.length, 6);
}

async function offline(repo: TestRepo, f: Fixture) {
  const start = await f.seed();
  f.sends.length = 0;
  f.fault.at = 1;
  const result = await field(f, ["owner", "alpha", "Sam"]);
  assert(result.ok && result.value.kind === "queued", JSON.stringify(result));
  assert.equal(f.tip(), start.tip);
  assert.deepEqual(f.queue()[0]?.actor?.ref, f.own);
  assert(f.queue()[0]?.attempt);
  return join(outboxDir(f.common), "1.json");
}

async function compete(f: Fixture, patch: Record<string, string>) {
  const port = gitRecordPort(gitAt(f.cwd, f.runner));
  assert(port);
  const result = await writeRecord(port, () => ({ ops: [{ op: "update", path: spec, patch }] }), { validate: validateRecordDoc });
  assert.equal(result.kind, "landed");
  return result.tip;
}

const sync = (f: Fixture) => runRecordSync(["record", "sync"], f.readers);
function selectSync(f: Fixture) {
  Object.assign(f.turn, { request: "record sync", id: crypto.randomUUID() });
}

export async function reconcileOwner(repo: TestRepo, f: Fixture) {
  const file = await offline(repo, f);
  await compete(f, { status: "paused" });
  selectSync(f);
  const original = readFileSync(file, "utf8");
  f.env.CODEX_THREAD_ID = "other-editor";
  assert(!(await sync(f)).ok);
  f.env.CODEX_THREAD_ID = f.own.id;
  assert.equal(readFileSync(file, "utf8"), original);
  writeFileSync(file, original.replace("Sam", "Pat"));
  assert(!(await sync(f)).ok);
  assert.equal(readFileSync(file, "utf8"), original.replace("Sam", "Pat"));
  writeFileSync(file, original);
  assert.equal(f.sends.length, 2);
  f.fault.at = 3;
  f.fault.lost = true;
  const retried = await sync(f);
  assert(retried.ok && retried.value.kind === "queued", JSON.stringify(retried));
  const accepted = f.tip();
  assert.equal(f.queue()[0]?.attempt?.previous?.length, 1);
  assert.equal(f.queue()[0]?.attempt?.commit, accepted);
  assert.partialDeepStrictEqual(doc(f, spec), { owner: "Sam", status: "paused", planVersion: 1 });
  const winner = await compete(f, { owner: "Joan" });
  selectSync(f);
  const cleared = await sync(f);
  assert(cleared.ok && cleared.value.kind === "synced", JSON.stringify(cleared));
  assert("sha" in cleared.value);
  assert.equal(cleared.value.sha, accepted);
  assert.equal(f.tip(), winner);
  assert.equal(doc(f, spec).owner, "Joan");
  assert.equal(f.sends.length, 4);
  assert(!f.stages.includes("reply"));
  assert(!(await sync(f)).ok);
  assert.deepEqual(f.queue(), []);
}

export async function rewrittenHistory(repo: TestRepo, f: Fixture) {
  const file = await offline(repo, f);
  const saved = readFileSync(file, "utf8");
  const tree = f.remote("rev-parse", f.tip() + "^{tree}");
  const replacement = f.remote("commit-tree", tree, "-m", "Unrelated board with the same join");
  f.remote("update-ref", RECORD_REF, replacement, f.tip());
  selectSync(f);
  assert(!(await sync(f)).ok);
  assert.equal(f.tip(), replacement);
  assert.equal(readFileSync(file, "utf8"), saved);
  assert.equal(f.sends.length, 1);
}

export async function ownerConflict(repo: TestRepo, f: Fixture) {
  const file = await offline(repo, f);
  const winner = await compete(f, { owner: "Joan" });
  assert(!(await sync(f)).ok);
  assert(!f.queue()[0]?.refused);
  selectSync(f);
  assert.partialDeepStrictEqual(await sync(f), { ok: false, status: "conflict", pending: 1 });
  const saved = readFileSync(file, "utf8");
  const show = propose(f, "record keep-published alpha owner", "Keep the published owner");
  show(await runFieldRecovery(f.turn.request.split(" "), f.readers));
  assert(!f.turn.question.includes("Proposal "));
  f.turn.answer = "Keep the published focus";
  const drop = () => runFieldRecovery(["reply", "keep-published"], f.readers);
  assert(!(await drop()).ok);
  assert.equal(readFileSync(file, "utf8"), saved);
  f.turn.answer = "Keep the published owner.";
  assert((await drop()).ok);
  assert.deepEqual(f.queue(), []);
  assert.equal(f.tip(), winner);
  assert.equal(f.sends.length, 2);
}

function pendingDraft(repo: TestRepo) {
  withSettings(repo);
  repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
  repo.write("docs/specs/alpha/phases/phase-1.md", "# First\n");
  const row = { id: "1", title: "First", needs: [], file: "phases/phase-1.md", tasks: ["Build", "Review"] };
  repo.write("draft.json", JSON.stringify({ phases: [row] }));
  repo.commitAll("draft");
  repo.git("push", "-q", "origin", "main");
  return ["plan", "apply", "alpha", "--file", "draft.json"];
}

export async function previewDraft(repo: TestRepo, f: Fixture) {
  const args = pendingDraft(repo);
  f.turn.request = "create alpha";
  const preview = await runCoordinationRequest(args, f.readers);
  assert(preview.ok && preview.value.kind === "question");
  assert(!/Proposal |Reply exactly/.test(preview.value.finalAnswer));
  assert.equal(f.sends.length, 0);
  f.turn.question = preview.value.finalAnswer;
  const answer = () => runCoordinationRequest(["reply", "plan"], f.readers);
  f.turn.answer = "Looks good but wait.";
  assert(!(await answer()).ok);
  assert.equal(f.sends.length, 0);
  f.turn.answer = "Yes, go ahead!";
  const applied = await answer();
  assert(applied.ok && applied.value.kind === "applied" && applied.value.progress === "created");
  assert.equal(doc(f, spec).planVersion, 1);
  assert.equal(doc(f, phase).tasks.length, 2);
  assert(!(await answer()).ok);
  assert.equal(f.sends.length, 2);
}

export async function approvedDraft(repo: TestRepo, f: Fixture) {
  const args = pendingDraft(repo);
  f.turn.request = "plan apply alpha --file draft.json";
  const apply = () => runCoordinationRequest(args, f.readers);
  const result = await apply();
  assert(result.ok && result.value.kind === "applied", JSON.stringify(result));
  assert(!f.stages.includes("reply"));
  assert.equal(result.value.progress, "created");
  assert.equal(result.value.ended, f.tip());
  assert.equal(doc(f, spec).planVersion, 1);
  assert.equal(doc(f, phase).tasks.length, 2);
  assert(!(await apply()).ok);
  assert.equal(f.sends.length, 2);
}
