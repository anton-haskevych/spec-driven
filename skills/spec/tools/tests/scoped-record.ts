import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sourceDocPath } from "../cards/paths";
import { RECORD_REF } from "../record/layout";
import { outboxDir, OUTBOX_LOCK, queueIntent } from "../record/outbox";
import type { TestRepo } from "./git-repo";
import { setup, type Fixture } from "./question-coordination";

type Board = Awaited<ReturnType<typeof setup>>;

const sync = ["record", "sync"];
const source = ["card", "source", "c96", "--quote", "Keep", "--app", "chat"];

export async function sourceReplay(_repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  f.fault.at = 1;
  const before = f.tip();
  const queued = await f.start(source);
  assert(queued.ok && queued.value.kind === "queued", JSON.stringify(queued));
  assert.deepEqual([...f.selections], [f.turn.id]);
  const first = f.queue()[0];
  assert(first?.attempt);
  assert.equal(f.tip(), before);
  const file = join(outboxDir(f.common), first.n + ".json");
  const original = readFileSync(file, "utf8");
  assert(!(await f.run(sync)).ok);
  assert(!(await f.start(sync, "record status")).ok);
  assert.equal(readFileSync(file, "utf8"), original);
  writeFileSync(file, original.replace("Keep", "Other"));
  assert(!(await f.start(sync)).ok);
  assert.equal(f.sends.length, 1);
  writeFileSync(file, original);
  const result = await f.start(sync);
  assert(result.ok && result.value.kind === "synced", JSON.stringify(result));
  assert.equal(f.remote("rev-parse", f.tip() + "^"), before);
  assert.partialDeepStrictEqual(f.doc(sourceDocPath("c96", "b")), { actor: f.actor, quote: "Keep", ref: "session " + f.own.id });
  assert(!(await f.run(sync)).ok);
  assert.deepEqual(f.queue(), []);
  assert.equal(f.sends.length, 2);
  assert.deepEqual(f.replyReads, []);
  assert(!f.stages.includes("reply"));
}

async function unreadable(fixture: Fixture, after: number) {
  const host = fixture.readers.board;
  const original = host.runner;
  let injected = false;
  host.runner = { run(argv, options) {
    if (!injected && fixture.sends.length === after && argv[1] === "ls-remote" && argv.includes(RECORD_REF)) {
      injected = true;
      return { code: 1, stdout: "", stderr: "readback unavailable" };
    }
    return original.run(argv, options);
  } };
  return { ...await setup(fixture), injected: () => injected };
}

async function recoverSource(f: Board, count: number) {
  const accepted = f.tip();
  assert.equal(f.queue()[0]?.attempt?.commit, accepted);
  const dir = outboxDir(f.common);
  const ref = { ...f.own, id: "peer" };
  const n = queueIntent(dir, { actor: { ...f.actor, ref }, session: ref.id, command: "field",
    args: { key: "owner", value: "Alex", expected: null, spec: "alpha" } }, new Date());
  const peer = join(dir, n + ".json");
  const saved = readFileSync(peer);
  const result = await f.start(sync);
  assert(result.ok && result.value.kind === "synced", JSON.stringify(result));
  assert(!(await f.run(sync)).ok);
  assert.deepEqual(readFileSync(peer), saved);
  assert.equal(f.queue().length, 1);
  assert.equal(f.sends.length, count);
  assert.equal(f.tip(), accepted);
  assert(!f.stages.includes("reply"));
}

export async function sourceReadback(_repo: TestRepo, fixture: Fixture) {
  const f = await unreadable(fixture, 1);
  const result = await f.start(source);
  assert(result.ok && result.value.kind === "queued", JSON.stringify(result));
  assert(f.injected());
  const original = f.turn.id;
  await recoverSource(f, 1);
  assert.notEqual(f.turn.id, original);
  assert.deepEqual([...f.selections], [original, f.turn.id]);
  assert.deepEqual(f.replyReads, []);
  assert.partialDeepStrictEqual(f.doc(sourceDocPath("c96", "b")), { actor: f.actor, quote: "Keep" });
}

export async function replayReadback(_repo: TestRepo, fixture: Fixture) {
  const f = await unreadable(fixture, 2);
  f.fault.at = 1;
  const result = await f.start(source);
  assert(result.ok && result.value.kind === "queued");
  assert(!(await f.start(sync)).ok);
  assert(f.injected());
  await recoverSource(f, 2);
}

export async function fieldReadback(_repo: TestRepo, fixture: Fixture) {
  const f = await unreadable(fixture, 1);
  const result = await f.start(["owner", "alpha", "me"]);
  assert(result.ok && result.value.kind === "queued", JSON.stringify(result));
  assert(f.injected());
  const accepted = f.tip();
  assert.equal(f.queue()[0]?.attempt?.commit, accepted);
  assert.partialDeepStrictEqual(f.queue()[0], { actor: f.actor, args: { value: "spec-tests" } });
  const reconciled = await f.start(sync);
  assert(reconciled.ok && reconciled.value.kind === "synced", JSON.stringify(reconciled));
  assert.equal(f.tip(), accepted);
  assert.equal(f.sends.length, 1);
  assert.deepEqual(f.queue(), []);
  assert.deepEqual(f.doc(f.stamp).ref, f.own);
}

export async function sourceQueueRace(_repo: TestRepo, fixture: Fixture) {
  const host = fixture.readers.board;
  const original = host.runner;
  const dir = outboxDir(fixture.common);
  let injected = false;
  host.runner = { run(argv, options) {
    const result = original.run(argv, options);
    if (!injected && argv[1] === "ls-remote" && argv.includes(RECORD_REF) && existsSync(join(dir, OUTBOX_LOCK))) {
      const [first] = fixture.queue();
      assert(first?.attempt);
      writeFileSync(join(dir, "2.json"), JSON.stringify({ ...first, n: 2 }));
      injected = true;
    }
    return result;
  } };
  const f = await setup(fixture);
  f.fault.at = 1;
  const before = f.tip();
  const result = await f.start(source);
  assert(result.ok && result.value.kind === "queued");
  const originalBytes = readFileSync(join(dir, "1.json"));
  assert(!(await f.start(sync)).ok);
  assert(injected);
  assert.deepEqual(readFileSync(join(dir, "1.json")), originalBytes);
  assert.deepEqual(f.queue().map(row => row.n), [1, 2]);
  assert.equal(f.tip(), before);
  assert.equal(f.sends.length, 1);
}

export async function recordDestination(repo: TestRepo, fixture: Fixture) {
  const f = await setup(fixture);
  const before = f.tip();
  const editor = ["owner", "alpha", "me"];
  repo.git("remote", "set-url", "--push", "origin", join(repo.root, "other.git"));
  try {
    const result = await f.start(editor);
    assert(!result.ok);
    assert.equal(f.tip(), before);
    assert.equal(f.sends.length, 0);
    assert.deepEqual(f.queue(), []);
  } finally { repo.git("config", "--unset", "remote.origin.pushurl"); }
}
