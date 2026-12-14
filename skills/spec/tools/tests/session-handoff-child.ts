import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gitAt } from "../core/git";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedSession } from "../runtime/codex/paired-session";
import type { RuntimeId } from "../runtime/sessions";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { setup } from "./joined-cycle";
import { pairedFixture } from "./paired-board-remote";
import { cannedGh } from "./stub-runner";

export interface SessionLeg {
  cwd: string;
  home: string;
  reviewer: string;
  origin: string;
  runtime: RuntimeId;
  sessionId: string;
  interrupt: boolean;
}

function checkout({ cwd, home, origin }: SessionLeg): TestRepo {
  const git = gitAt(cwd, systemRunner);
  const unused = (): never => { throw Error("unexpected checkout operation"); };
  return {
    dir: cwd, root: home, origin, clone: unused, addWorktree: unused, cleanup: unused, commitAll: unused,
    git(...args) {
      const result = git.out(args);
      if (!result.ok) throw Error(result.reason);
      return result.value;
    },
    write(path, text) {
      const file = join(cwd, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
  };
}

async function run(leg: SessionLeg) {
  const { cwd, runtime, sessionId, home } = leg;
  assert.equal(realpathSync(process.cwd()), cwd);
  const repo = checkout(leg);
  const branch = "feat/alpha";
  const spec = "alpha";
  const phase = "1";
  const target = { spec, phase, branch, defaultBranch: "main", docs: "main", head: repo.git("rev-parse", "HEAD") } as const;
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const doc = (path: string, sha = RECORD_REF): unknown => JSON.parse(origin("show", sha + ":" + path));
  const before = readPhaseDoc(doc(phaseDocPath(spec, phase))).doc;
  const version = readSpecDoc(doc(specDocPath(spec))).doc?.planVersion;
  assert(before?.handoff && version);
  assert.equal(origin("ls-tree", RECORD_REF, "--", "sessions"), "");
  assert.equal(repo.git("branch", "--show-current"), branch);
  const pair = pairedFixture(repo, systemRunner, sessionId);
  const modulePath = join(pair.claudeRoot, "skills/spec/tools");
  const start: typeof setup = runtime === "claude" ? (await import(join(modulePath, "tests/joined-cycle.ts"))).setup : setup;
  const session: typeof runPairedSession = runtime === "claude"
    ? (await import(join(modulePath, "runtime/codex/paired-session.ts"))).runPairedSession : runPairedSession;
  const f = await start(repo, systemRunner, cannedGh(systemAsyncRunner, [[["gh"], { stdout: "[]" }]]), pair, runtime, target);
  assert.equal(f.actor.ref.id, sessionId);
  assert.equal(f.actor.ref.source.runtime, runtime);
  assert(f.pack.includes(before.handoff.note.trim()), "pickup did not deliver the preceding board note");
  for (const task of before.tasks) assert(f.pack.includes(task.text), "pickup omitted " + task.id);
  const claim = f.held();
  assert(claim);
  const notice = async () => {
    const initial = f.record();
    const current = await session(f.selection, { action: "notice", spec, generation: pair.generation },
      async () => ({ ok: true, value: true }), { ...f.board, memoryDir: home });
    if (!current.ok) throw Error(current.reason);
    assert.equal(current.value.kind, "notice");
    assert.deepEqual(current.value.actor, f.actor);
    assert.equal(f.record(), initial);
    return current.value;
  };
  const loaded = await notice();
  assert.equal(loaded.notice, undefined);
  assert.equal(loaded.receipt.planVersion, version);
  assert.equal(loaded.receipt.sessionVersion, origin("rev-parse", RECORD_REF + ":" + f.session));
  const registration = (sha: string) => {
    const raw = doc(f.session, sha);
    assert(raw && typeof raw === "object" && "ref" in raw && "planVersion" in raw);
    assert.deepEqual(raw.ref, f.actor.ref);
    return raw.planVersion;
  };
  assert.equal(registration(f.record()), version);
  if (leg.interrupt) {
    const peer = gitRecordPort(gitAt(leg.reviewer, systemRunner));
    assert(peer);
    const plan = PLAN_INTENTS.task.plan({ spec, phase, action: "add", texts: ["Check the revised plan"] });
    const edited = await writeRecord(peer, plan, { validate: validateRecordDoc });
    assert.equal(edited.kind, "landed");
    const changed = await notice();
    assert.equal(changed.receipt.planVersion, version + 1);
    assert.match(changed.notice ?? "", /v1 → v2.*1\.2 added to phase 1/);
    assert.equal((await notice()).notice, undefined);
    assert.equal(registration(f.record()), version);
  }
  const note = "Continue from " + sessionId + ".\n";
  const phaseVersion = origin("rev-parse", RECORD_REF + ":" + f.path);
  const updates = { note, phaseVersion };
  const initial = f.record();
  const sends = f.activity.sends;
  const queue = outboxDir(f.common);
  if (leg.interrupt) {
    f.activity.loseReply = true;
    assert.equal((await f.send(updates)).ok, false);
    assert(!f.activity.loseReply);
    assert.equal(f.held(), claim);
    const pending = listOutbox(queue, [f.actor.ref.source]);
    assert.equal(pending.length, 1);
    assert.deepEqual(pending[0]?.actor, f.actor);
    assert.equal(pending[0]?.attempt?.commit, f.record());
    assert.equal(registration(f.record()), version + 1);
    if (runtime === "codex") f.activity.codex = "reconnected";
  }
  const sent = await f.send({ ...updates, action: leg.interrupt ? "reconcile" : "publish" });
  if (!sent.ok) throw Error(sent.reason);
  assert.equal(f.activity.sends, sends + 2);
  assert.equal(origin("rev-parse", sent.recordHead + "^"), initial);
  assert.equal(origin("rev-parse", RECORD_REF + "^"), sent.recordHead);
  assert.equal(registration(sent.recordHead), version + Number(leg.interrupt));
  const handoff = readPhaseDoc(doc(f.path)).doc?.handoff;
  assert.equal(handoff?.note, note);
  assert.deepEqual(handoff.actor, f.actor);
  assert.equal(f.held(), "");
  assert(!existsSync(join(cwd, claimPath)));
  assert.equal(origin("ls-tree", RECORD_REF, "--", "sessions"), "");
  assert.equal(listOutbox(queue).length, 0);
  assert.equal(repo.git("status", "--porcelain"), "");
  console.log(JSON.stringify({ pid: process.pid, cwd, actor: f.actor, incoming: before.handoff, version, note }));
}

if (import.meta.main) await run(JSON.parse(process.argv[2]!));
