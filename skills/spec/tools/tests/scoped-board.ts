import assert from "node:assert/strict";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { specDocPath, phaseDocPath } from "../plan/kinds";
import { sessionDocPath } from "../sessions/session-doc";
import type { boardCommands } from "./board-command-fixture";
import type { TestRepo } from "./git-repo";
import { specFiles } from "./join-fixtures";
import { withSettings } from "./tree";

type Fixture = ReturnType<typeof boardCommands> & { seed(): Promise<{ tip: string }> };
const batch = ["phase", "task", "alpha", "1", "--add", "Build", "--add", "Review"];
const edit = ["update", "alpha", "edit", "1.1", "Keep both", "--from", "1"];
const doc = (f: Fixture, path: string, at = f.tip()) => JSON.parse(f.remote("show", at + ":" + path));

async function applyOnce(repo: TestRepo, f: Fixture, args: string[]) {
  const run = () => runCoordinationRequest(args, f.readers);
  const result = await run();
  assert(result.ok && result.value.kind === "board-ended", JSON.stringify(result));
  const { published, ended } = result.value;
  const stamp = sessionDocPath(f.own);
  assert.equal(ended, f.tip());
  assert.equal(f.remote("rev-parse", ended + "^"), published.board);
  assert.equal(f.remote("diff", "--name-status", published.board, ended), "D\t" + stamp);
  assert.deepEqual(doc(f, stamp, published.board).ref, f.own);
  assert.equal(repo.git("status", "--porcelain"), "");
  const sends = [...f.sends];
  assert(!(await run()).ok);
  assert.deepEqual(f.sends, sends);
  assert.equal(f.tip(), ended);
  assert(!f.stages.includes("reply"));
  return published;
}

async function scopedBatch(repo: TestRepo, f: Fixture) {
  const { tip } = await f.seed();
  f.sends.length = 0;
  f.turn.request = "phase task alpha 1 --add Build --add Review";
  for (const other of [[...batch.slice(0, 5), "Build --add Review"], [...batch.slice(0, 5), "Review", "--add", "Build"]])
    assert(!(await runCoordinationRequest(other, f.readers)).ok);
  assert.equal(f.sends.length, 0);
  const result = await applyOnce(repo, f, batch);
  assert.equal(f.remote("rev-parse", result.board + "^"), tip);
  assert.deepEqual([...f.selections], [f.turn.id]);
  assert.deepEqual(f.replyReads, []);
  assert.equal(doc(f, specDocPath("alpha")).planVersion, 2);
  assert.deepEqual(doc(f, phaseDocPath("alpha", "1")).tasks.map((t: { text: string }) => t.text), ["Do the thing", "Build", "Review"]);
  assert.equal(f.sends.length, 2);
}

async function scopedEdit(repo: TestRepo, f: Fixture) {
  await f.seed();
  f.sends.length = 0;
  f.turn.request = 'update alpha edit 1.1 "Keep both" --from 1';
  assert(!(await runCoordinationRequest([...edit.slice(0, -1), "2"], f.readers)).ok);
  await applyOnce(repo, f, edit);
  assert.equal(doc(f, phaseDocPath("alpha", "1")).tasks[0].text, "Keep both");
  assert.equal(f.sends.length, 2);
}

async function joinFilePlan(repo: TestRepo, f: Fixture) {
  withSettings(repo);
  repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n# Alpha\n");
  for (const [file, text] of specFiles([{ id: "1", tasks: ["Build"] }])) repo.write("docs/specs/alpha/" + file, text);
  repo.commitAll("publish file plan");
  repo.git("push", "-q", "origin", "main");
  f.turn.request = "join alpha";
  const result = await applyOnce(repo, f, ["join", "alpha"]);
  assert(result.change === "joined");
  assert.equal(f.remote("rev-parse", "main"), result.main);
  assert.match(f.remote("show", "main:docs/specs/alpha/progress.md"), /On the board/);
  assert.equal(doc(f, specDocPath("alpha")).joinedFrom, repo.git("rev-parse", "HEAD"));
}

async function scopedJoin(repo: TestRepo, f: Fixture) {
  await joinFilePlan(repo, f);
  const board = f.tip();
  const args = ["join", "alpha", "--tidy"];
  assert(!(await runCoordinationRequest(args, f.readers)).ok);
  f.turn.id = crypto.randomUUID();
  f.turn.request = "join alpha --tidy";
  const result = await runCoordinationRequest(args, f.readers);
  assert(result.ok && result.value.kind === "tidied", JSON.stringify(result));
  assert(!f.stages.includes("reply"));
  assert.equal(f.tip(), board);
  assert(!f.remote("show", "main:docs/specs/alpha/phases/phase-1.md").includes("[ ] Build"));
}

async function scopedImport(repo: TestRepo, f: Fixture) {
  await joinFilePlan(repo, f);
  repo.git("switch", "-c", "feat/alpha");
  for (const [file, text] of specFiles([{ id: "1", tasks: [["Build", true]] }])) repo.write("docs/specs/alpha/" + file, text);
  repo.commitAll("complete Build");
  repo.git("push", "-q", "-u", "origin", "feat/alpha");
  f.turn.id = crypto.randomUUID();
  f.turn.request = "join alpha --from-tree";
  const args = ["join", "alpha", "--from-tree"];
  const result = await runCoordinationRequest(args, f.readers);
  assert(result.ok && result.value.kind === "recorded" && result.value.registration === "ended", JSON.stringify(result));
  assert(!f.stages.includes("reply"));
  const task = doc(f, phaseDocPath("alpha", "1")).tasks[0];
  assert.equal(task.evidence, repo.git("rev-parse", "HEAD"));
  assert.deepEqual(task.doneBySession.ref, f.own);
}

async function scopedLostEnd(repo: TestRepo, f: Fixture) {
  await f.seed();
  f.sends.length = 0;
  Object.assign(f.fault, { at: 2, lost: true });
  f.turn.request = "phase task alpha 1 --add Build --add Review";
  await applyOnce(repo, f, batch);
  assert.equal(f.sends.length, 2);
}

async function scopedChoice(repo: TestRepo, f: Fixture) {
  const { tip } = await f.seed();
  f.turn.request = "update alpha";
  const preview = await runCoordinationRequest(batch, f.readers);
  assert(preview.ok && preview.value.kind === "question");
  assert(!preview.value.finalAnswer.includes("Proposal "));
  assert.equal(f.tip(), tip);
  f.turn.id = crypto.randomUUID();
  f.turn.request = "update alpha drop 1.1 --from 1";
  const result = await runCoordinationRequest(f.turn.request.split(" "), f.readers);
  assert(result.ok && result.value.kind === "question", JSON.stringify(result));
  assert(!result.value.finalAnswer.includes("Proposal "));
  assert.equal(f.tip(), tip);
  assert(!f.stages.includes("reply"));
}

export const scopedCases = [scopedBatch, scopedEdit, scopedJoin, scopedImport, scopedChoice, scopedLostEnd];
