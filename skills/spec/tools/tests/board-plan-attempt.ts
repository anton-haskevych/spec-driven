import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { nativeThread } from "./codex-fixture";
import { validateRecordDoc, specDocPath } from "../plan/kinds";
import { runPlanApply } from "../runtime/codex/plan-apply";
import { sessionDocPath } from "../sessions/session-doc";
import type { boardCommands } from "./board-command-fixture";
import type { TestRepo } from "./git-repo";
import { withSettings } from "./tree";

type Fixture = ReturnType<typeof boardCommands>;
const progress = "docs/specs/alpha/progress.md";
const draft = JSON.stringify({ phases: [{ id: "1", title: "First", needs: [], file: "phases/phase-1.md", tasks: ["Build"] }] });

async function start(repo: TestRepo, f: Fixture) {
  withSettings(repo);
  repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
  repo.write("docs/specs/alpha/phases/phase-1.md", "# First\n");
  repo.write("draft.json", draft);
  repo.commitAll("draft");
  repo.git("push", "-q", "origin", "main");
  f.turn.request = "plan apply alpha --file draft.json";
  return repo.git("rev-parse", "HEAD");
}

async function interrupted(repo: TestRepo, f: Fixture, at: number, lost: boolean) {
  const head = await start(repo, f);
  Object.assign(f.fault, { at, lost });
  await runPlanApply(["plan", "apply", "alpha", "--file", "draft.json"], f.readers);
  assert.equal(f.sends.length, at);
  assert(!existsSync(join(f.cwd, progress)));
  const recover = () => runPlanApply(["reconcile", "plan"], f.readers);
  assert(!(await runPlanApply(["plan", "apply", "alpha", "--file", "draft.json"], f.readers)).ok);
  if (!lost) {
    assert(!(await recover()).ok);
    assert.equal(f.sends.length, at);
    assert(!existsSync(join(f.cwd, progress)));
    return;
  }
  const journal = join(f.common, readdirSync(f.common).find(path => path.endsWith(".json.creation"))!);
  const saved = readFileSync(journal, "utf8");
  writeFileSync(journal, saved + " ");
  assert(!(await recover()).ok);
  writeFileSync(journal, saved);
  const approved = f.turn.request;
  f.turn.request += "Other plan";
  assert(!(await recover()).ok);
  f.turn.request = approved;
  repo.write("draft.json", draft + "\n");
  assert(!(await recover()).ok);
  repo.write("draft.json", draft);
  repo.write(progress, "Keep this");
  assert(!(await recover()).ok);
  assert.equal(readFileSync(join(f.cwd, progress), "utf8"), "Keep this");
  unlinkSync(join(f.cwd, progress));
  assert.equal(f.sends.length, at);
  const result = await recover();
  assert(result.ok && result.value.kind === "applied", JSON.stringify(result));
  const { sha, ended } = result.value;
  assert.equal(result.value.planVersion, 1);
  assert.deepEqual(result.value.author.ref, f.own);
  assert.equal(sha, f.sends[0]!.split(":")[0]);
  assert.equal(ended, f.tip());
  assert.equal(f.remote("rev-parse", "main"), head);
  const actor = sessionDocPath(f.own);
  assert.deepEqual(JSON.parse(f.remote("show", sha + ":" + actor)).ref, f.own);
  assert.equal(JSON.parse(f.remote("show", sha + ":" + specDocPath("alpha"))).planVersion, 1);
  assert.equal(f.remote("diff", "--name-status", sha, f.tip()), "D\t" + actor);
  assert.match(readFileSync(join(f.cwd, progress), "utf8"), /On the board/);
  assert(!(await recover()).ok);
  assert.equal(f.sends.length, 2);
}

function recordedHistory(f: Fixture) {
  const { id, request } = f.turn;
  f.turn.id = crypto.randomUUID();
  const entry = { type: "text", text: request };
  const skill = { type: "skill", name: "spec-driven:spec", path: f.executionPath };
  const turns = [
    { id, status: "interrupted", items: [{ id: "request", type: "userMessage", content: [entry, skill] }] },
    { id: f.turn.id, status: "inProgress", items: [] },
  ];
  const thread = nativeThread(f.own.id, f.cwd).thread;
  f.readers.board.history = async () => ({
    close() {},
    async request(method, params) {
      assert.equal(params.threadId, f.own.id);
      if (method === "thread/read") return { ok: true, value: { thread: { ...thread, status: { type: "active", activeFlags: [] } } } };
      const data = method === "thread/turns/list" ? turns.toReversed()
        : turns.find(turn => turn.id === params.turnId)!.items.map(item => ({ turnId: params.turnId, item }));
      return { ok: true, value: { data, nextCursor: null } };
    },
  });
  return { id, entry };
}

async function laterTurn(repo: TestRepo, f: Fixture) {
  await start(repo, f);
  Object.assign(f.fault, { at: 1, lost: true });
  assert(!(await runPlanApply(["plan", "apply", "alpha", "--file", "draft.json"], f.readers)).ok);
  const sha = f.tip();
  const { id, entry } = recordedHistory(f);
  const recover = () => runPlanApply(["reconcile", "plan", id], f.readers);
  assert(!(await runPlanApply(["reconcile", "plan"], f.readers)).ok);
  const original = f.turn.request;
  f.turn.request = "reconcile plan alpha";
  entry.text = "create beta";
  assert(!(await recover()).ok);
  entry.text = original;
  assert.equal(f.sends.length, 1);
  const result = await recover();
  assert(result.ok && result.value.kind === "applied", JSON.stringify(result));
  assert.equal(result.value.sha, sha);
  assert.equal(result.value.progress, "created");
  assert.equal(f.sends.length, 2);
}

async function competingOwner(repo: TestRepo, f: Fixture) {
  await start(repo, f);
  Object.assign(f.fault, { at: 1, lost: true });
  assert(!(await runPlanApply(["plan", "apply", "alpha", "--file", "draft.json"], f.readers)).ok);
  const port = gitRecordPort(gitAt(f.cwd, f.runner));
  assert(port);
  const path = specDocPath("alpha");
  const peer = await writeRecord(port, () => ({ ops: [{ op: "update", path, patch: { owner: "Another editor" } }] }),
    { validate: validateRecordDoc });
  assert(peer.kind === "landed");
  assert(!(await runPlanApply(["reconcile", "plan"], f.readers)).ok);
  f.turn.id = crypto.randomUUID();
  assert(!(await runPlanApply(["plan", "apply", "alpha", "--file", "draft.json"], f.readers)).ok);
  assert.equal(f.tip(), peer.tip);
  const doc = JSON.parse(f.remote("show", peer.tip + ":" + path));
  assert.equal(doc.planVersion, 1);
  assert.equal(doc.owner, "Another editor");
  assert.equal(f.sends.length, 2);
  assert(!existsSync(join(f.cwd, progress)));
}

export const boardPlanCases = [
  laterTurn, competingOwner,
  function lostCreation(repo: TestRepo, f: Fixture) { return interrupted(repo, f, 1, true); },
  function lostEnd(repo: TestRepo, f: Fixture) { return interrupted(repo, f, 2, true); },
  function rejectedCreation(repo: TestRepo, f: Fixture) { return interrupted(repo, f, 1, false); },
  function rejectedEnd(repo: TestRepo, f: Fixture) { return interrupted(repo, f, 2, false); },
];
