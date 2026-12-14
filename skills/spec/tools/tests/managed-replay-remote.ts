import { expect } from "bun:test";
import { hostname } from "node:os";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { intentRunners } from "../plan/intents";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { flushOutbox, listOutbox, outboxDir, queueIntent, sendIntent } from "../record/outbox";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { SessionSnapshot } from "../runtime/sessions";
import { activateWriter, rollbackWriter, verifyWriter, type WriterTransitionContext } from "../runtime/writer-contract";
import { legacyClaudeRef } from "../sessions/own";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimant, runtimeSession } from "./runtime-claim-factories";

const own = legacyClaudeRef(claimant.id);
const sources = [own.source, claimant.source];
const now = new Date("2026-12-11T12:00:00Z");
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
const installations = sources.map((source) => ({
  source, candidate: { ...candidate, root: source === own.source ? root : "/other-package" },
}));

type FirstPush = "interrupted" | "lost" | "stale" | "conflict" | "delayed";

export async function managedFirstPush(dir: string, runner: Runner, scenario: FirstPush) {
  const projectDir = realpathSync(dir);
  const port = gitRecordPort(gitAt(projectDir, runner));
  if (!port) throw Error("no origin");
  await editSpec(port, { layout: RECORD_LAYOUT });
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(claimant, { cwd: projectDir })],
    coverage: sources.map((source) => ({ source, state: "complete" })),
  };
  const deps: ManagedBoardDeps = {
    own: claimant, runner, installations: sources.map((source) => ({ source, candidate })),
    env: { CODEX_THREAD_ID: claimant.id }, now: () => now,
    inspectCandidate: () => ({ ok: true, value: candidate }),
    refreshSessions: async () => ({ ok: true, value: snapshot }),
  };
  const active = await withWorkspaceLease(projectDir, runner, async (verifyLease) =>
    activateWriter({ ...deps, verifyLease, projectDir }, snapshot, true));
  if (!active.ok) throw Error(active.reason);
  const generation = active.value;
  if (scenario === "delayed") return delayedFirstPush(projectDir, deps, generation, port);
  const request = { action: "field", generation, intent: { spec: "alpha", key: "owner", value: "Alex" } } as const;
  const reply = await managedBoard(projectDir, request, interruptedSender(deps, scenario));
  if (scenario === "lost" || scenario === "conflict") expect(reply).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  else expect(reply.ok).toBeFalse();
  const queue = outboxDir(join(projectDir, ".git"));
  const actor = { ref: claimant, host: hostname() };
  const [entry] = listOutbox(queue, sources);
  expect(entry).toMatchObject({ actor, command: "field", args: { ...request.intent, expected: null } });
  if (!entry?.attempt) throw Error("missing first attempt");
  if (scenario === "conflict") await editSpec(port, { owner: "Chris" });
  else expect(port.fetchTip()).toEqual({ kind: "at", sha: entry.attempt.commit });
  snapshot.sessions = [runtimeSession(own, { cwd: projectDir })];
  const peer = { ...deps, own, env: { CLAUDE_CODE_SESSION_ID: own.id }, readClaudeInitiator: () => ({ ok: true, value: { binding: own } } as const) };
  const before = port.fetchTip();
  const sync = await managedBoard(projectDir, { action: "sync", generation }, peer);
  expect(port.fetchTip()).toEqual(before);
  if (scenario === "conflict") {
    expect(sync.ok).toBeFalse();
    expect(listOutbox(queue, sources)).toMatchObject([{ actor, refused: expect.stringContaining("changed") }]);
  } else {
    expect(sync).toMatchObject({ ok: true, value: { kind: "synced", sha: entry.attempt.commit } });
    expect(listOutbox(queue, sources)).toEqual([]);
  }
}

async function delayedFirstPush(projectDir: string, deps: ManagedBoardDeps, generation: string, port: RecordPort) {
  const { runner } = deps;
  const dir = outboxDir(join(projectDir, ".git"));
  const actor = { ref: claimant, host: hostname() };
  const intent = { actor, session: claimant.id, command: "task", args: { spec: "alpha", phase: "2", action: "add", texts: ["Delayed"] } };
  const runners = intentRunners(gitAt(projectDir, runner));
  const result = await withWorkspaceLease(projectDir, runner, async (verifyLease) => {
    const ctx = { ...deps, projectDir, verifyLease };
    const boardSession = { own: claimant, sources, verifyLease: () => verifyWriter(ctx, generation) };
    const options = { boardSession, validate: validateRecordDoc };
    const offline = () => ({ kind: "offline", reason: "timeout" } as const);
    expect(await sendIntent({ ...port, push: offline }, dir, intent, runners, options, now)).toMatchObject({ kind: "queued" });
    const first = listOutbox(dir, sources)[0]?.attempt;
    if (!first) throw Error("missing first attempt");
    const interrupted: RecordPort = {
      ...port,
      push(commit, lease) {
        expect(port.push(first.commit, lease)).toEqual({ kind: "pushed" });
        expect(port.push(commit, lease)).toEqual({ kind: "refused" });
        return offline();
      },
    };
    expect(await flushOutbox(interrupted, dir, runners, options)).toMatchObject({ kind: "offline", pending: 1 });
    expect(await flushOutbox(port, dir, runners, options)).toMatchObject({ sent: 1, pending: 0 });
    expect(port.fetchTip()).toEqual({ kind: "at", sha: first.commit });
    return verifyLease();
  });
  expect(result).toEqual({ ok: true, value: true });
}

function interruptedSender(deps: ManagedBoardDeps, scenario: FirstPush): ManagedBoardDeps {
  const env = { CODEX_THREAD_ID: claimant.id };
  return { ...deps, env, runner: {
    run(args, options) {
      if (args[1] !== "push" || !args.at(-1)?.endsWith(":" + RECORD_REF)) return deps.runner.run(args, options);
      if (scenario !== "conflict") expect(deps.runner.run(args, options).code).toBe(0);
      if (scenario === "interrupted") throw Error("interrupted after push");
      if (scenario === "stale") env.CODEX_THREAD_ID = "another-session";
      return { code: 1, stdout: "", stderr: "lost push response" };
    },
  } };
}

async function editSpec(port: RecordPort, patch: Record<string, unknown>) {
  const written = await writeRecord(port, () => ({ ops: [{ op: "update", path: specDocPath("alpha"), patch }] }), { validate: validateRecordDoc });
  expect(written.kind).toBe("landed");
}

export async function managedReplay(dir: string, runner: Runner, advance: () => void) {
  const projectDir = realpathSync(dir);
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd: projectDir })],
    coverage: sources.map((source) => ({ source, state: "complete" })),
  };
  const result = await withWorkspaceLease(projectDir, runner, async (verifyLease) => {
    const ctx: WriterTransitionContext = {
      projectDir, runner, own, installations, verifyLease,
      inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
      refreshSessions: async () => ({ ok: true, value: snapshot }),
    };
    const active = await activateWriter(ctx, snapshot, true);
    if (!active.ok) throw Error(active.reason);
    await replayAcrossHosts(ctx, active.value, advance);
    return rollbackWriter(ctx, snapshot, active.value);
  });
  expect(result).toEqual({ ok: true, value: true });
}

async function replayAcrossHosts(ctx: WriterTransitionContext, generation: string, advance: () => void) {
  const git = gitAt(ctx.projectDir, ctx.runner);
  const port = gitRecordPort(git);
  if (!port) throw Error("no origin");
  const dir = outboxDir(join(ctx.projectDir, ".git"));
  const actor = { ref: claimant, host: hostname() };
  const args = { spec: "alpha", phase: "2", action: "add", texts: ["Offline task"] };
  queueIntent(dir, { actor, session: claimant.id, command: "task", args }, now);
  const flush = (target: RecordPort, id = generation) => flushOutbox(target, dir, intentRunners(git), {
    boardSession: { own, sources, verifyLease: () => verifyWriter(ctx, id) }, validate: validateRecordDoc,
  });
  const interrupted: RecordPort = {
    ...port,
    push(commit, lease) {
      expect(port.push(commit, lease)).toEqual({ kind: "pushed" });
      return { kind: "offline", reason: "response lost" };
    },
  };
  expect(await flush(port, crypto.randomUUID())).toMatchObject({ sent: 0, pending: 1 });
  expect(await flush(interrupted)).toMatchObject({ kind: "offline", pending: 1 });
  const entry = listOutbox(dir, sources)[0];
  expect(entry?.actor).toEqual(actor);
  if (!entry?.attempt) throw Error("missing commit evidence");
  advance();
  const tip = port.fetchTip();
  if (tip.kind !== "at" || tip.sha === entry.attempt.commit) throw Error("origin did not advance");
  const file = join(dir, "1.json");
  writeFileSync(file, JSON.stringify({ ...entry, attempt: { ...entry.attempt, commit: tip.sha } }));
  expect(await flush(port)).toMatchObject({ sent: 0, pending: 1 });
  writeFileSync(file, JSON.stringify(entry));
  expect(await flush(port)).toMatchObject({ sent: 1, pending: 0 });
  expect(port.fetchTip()).toEqual(tip);
}
