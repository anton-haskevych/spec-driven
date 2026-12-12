import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Reservation } from "../claims/managed";
import { previewOwnership } from "../commands/managed-ownership";
import { pickupPlan, type PickupTarget } from "../commands/managed-pickup-plan";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { EntryReceipt } from "../runtime/codex/entry-success";
import { runInstalledCycle } from "../runtime/codex/installed-cycle";
import { installedSelection } from "../runtime/codex/installed-selection";
import { runJoinedCycle, type JoinedCyclePort } from "../runtime/codex/joined-cycle";
import { managedReaders } from "../runtime/codex/managed";
import { installedPair } from "../runtime/codex/ownership-entry";
import { fileCommits } from "../runtime/codex/shared-handoff-scope";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import { sameSession } from "../runtime/identity";
import type { RuntimeId } from "../runtime/sessions";
import { verifyWriter } from "../runtime/writer-contract";

export type Held = { receipt: EntryReceipt; expected: Reservation };
export type Step = {
  runtime: RuntimeId;
  target: PickupTarget;
  generation: string;
  selections: Record<RuntimeId, WriterSelectionSession>;
  turn: string;
} & (
  | { action: "take" | "compete" | "missing-peer" }
  | { action: "publish"; held: Held; board: string; main: string; phaseVersion: string; note: string }
);

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

async function run(step: Step) {
  const { runtime, target, generation, selections, turn } = step;
  const cwd = realpathSync(process.cwd());
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const own = selections[runtime].ref;
  const snapshot = unwrap(await managedReaders(cwd, runtime));
  assert.deepEqual(snapshot.own, own);
  assert.equal(snapshot.initial.sessions.length, 2);
  for (const { ref, cwd } of Object.values(selections)) {
    assert(snapshot.initial.sessions.some(s => sameSession(s.ref, ref) && s.cwd === cwd && s.status === "busy"));
  }
  const { revision } = unwrap(inspectCandidate(root));
  const publish = step.action === "publish";
  const executionPath = runtime === "claude" ? root : join(root, "skills", publish ? "spec-handoff" : "spec-execute", "SKILL.md");
  const base = { cwd, generation, revision, executionPath, expectedOwn: own, shared: true, target } as const;
  let authorized = false;
  const port: JoinedCyclePort = {
    async read(dir, source) {
      assert.equal(dir, cwd);
      const row = selections[source.runtime];
      const sessions = step.action === "missing-peer" && source.runtime !== runtime ? [] : [row];
      return { ok: true, value: { cwd, source, state: "complete", sessions } };
    },
    async authorize(scope) {
      assert.deepEqual(scope.selection.own, own);
      assert.deepEqual(scope.request.target, target);
      assert.equal(scope.request.action, publish ? "handoff" : "execute");
      if (publish) {
        assert(authorized);
        assert.equal(scope.priorTurn, runtime + "-take");
      }
      const completed = scope.priorTurn ? { completed: scope.priorTurn } : {};
      return { ok: true, value: { scope, turn, approved: true, restarted: true, ...completed } };
    },
    async authorizeNote(scope) {
      assert(step.action === "publish");
      assert.deepEqual(scope.own, own);
      assert.deepEqual(scope.target, target);
      assert.deepEqual(scope.receipt, step.held.receipt);
      assert.deepEqual(scope.operation.expected, step.held.expected);
      assert.equal(scope.entryTurn, runtime + "-take");
      assert.equal(scope.operation.action, "note");
      assert.equal(scope.operation.note, step.note);
      authorized = true;
      return { ok: true, value: true };
    },
  };
  const selected = await installedSelection({ ...base, read: port.read });
  if (step.action === "missing-peer") {
    assert(!selected.ok);
    return { kind: "incomplete" } as const;
  }
  const installations = unwrap(installedPair(unwrap(selected)));
  const { spec, phase } = target;
  if (step.action === "publish") {
    const git = gitAt(cwd, systemRunner);
    const head = unwrap(git.out(["rev-parse", "HEAD"]));
    const commits = fileCommits(git, target.head, head);
    assert(commits?.length);
    const { note, held, board, main, phaseVersion } = step;
    const sent = await runJoinedCycle({ ...base, ...held, action: "publish", note, phaseVersion }, port,
      { history: { board, main, commits } });
    if (!sent.ok && !authorized) return { kind: "refused", reason: sent.reason } as const;
    if (!sent.ok) throw Error(sent.reason);
    const closed = sent.value;
    assert(authorized);
    assert(closed.kind === "unopened" && closed.branch === target.branch);
    return { kind: "published" } as const;
  }
  const read = unwrap(await snapshot.read());
  const plan = pickupPlan(read, target, { own, user: snapshot.holder.user });
  const args = runtime === "claude" ? ["execute", spec, phase]
    : ["--skill", executionPath, "--revision", revision, "--request", spec + " " + phase];
  const entry = await runInstalledCycle({ ...base, action: "execute", args }, port);
  if (step.action === "compete") {
    assert(!plan.ok && plan.reason.includes("claim"));
    assert(!entry.ok && entry.reason.includes("ownership"));
    return { kind: "contested" } as const;
  }
  const current = unwrap(plan);
  if (!entry.ok) throw Error(entry.reason);
  const ready = entry.value;
  assert(ready.kind === "ready" && ready.receipt.registration.kind === "registered");
  assert(current.kind === "joined" && current.note && ready.pack.includes(current.note.trim()));
  const expected = unwrap(await previewOwnership(cwd, { action: "release", spec, phase }, {
    own, holder: snapshot.holder, read: snapshot.read, runner: systemRunner, now: () => new Date().toISOString(),
    verifyWriter: verifyLease => verifyWriter({ projectDir: cwd, own, runner: systemRunner, verifyLease, installations, inspectCandidate }, generation),
  }));
  return { kind: "held", held: { receipt: ready.receipt, expected } } as const;
}

export type Outcome = Awaited<ReturnType<typeof run>>;
assert(process.env.GIT_ALLOW_PROTOCOL === "file" && process.env.GIT_CONFIG_GLOBAL === "/dev/null");
const step: Step = JSON.parse(process.argv[2]!);
assert.equal(Boolean(process.env.CODEX_THREAD_ID), step.runtime === LOCAL_CODEX.runtime);
console.log(JSON.stringify(await run(step)));
