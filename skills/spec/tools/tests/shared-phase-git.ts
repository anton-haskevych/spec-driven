import { expect } from "bun:test";
import { managedEditFeedback } from "../hooks/managed-feedback";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { writeFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { sessionStateFile } from "../core/session-state";
import { sessionKey } from "../runtime/identity";
import { originalProof } from "../runtime/codex/entry-recovery";
import { previousTurn } from "../runtime/codex/installed-cycle";
import { entryFile, readEntry } from "../runtime/codex/managed-entry-intent";
import { managedStatus } from "../commands/managed-status";
import { listOutbox, outboxDir } from "../record/outbox";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { own } from "./installed-writer-fixture";
import { phaseFixture, type PhaseRunners } from "./shared-phase-fixture";
import { RECORD_REF } from "../record/layout";
import { phaseDocPath } from "../plan/kinds";
import { checkUpdate } from "./shared-update-git";

type Fixture = Awaited<ReturnType<typeof phaseFixture>>;
const resume = ["resume", "alpha"];

function snapshot(repo: TestRepo, fixture: Fixture) {
  const { native: { common }, file } = fixture;
  const paths = [file, file + ".success", file + ".installed", file + ".handoff", join(repo.dir, claimPath)];
  const state = join(common, "spec-board");
  const key = createHash("sha256").update(sessionKey(own.codex)).digest("hex");
  const memory = statSync(sessionStateFile("plan.ref", key), { throwIfNoEntry: false })?.mtimeMs;
  return {
    memory, records: readdirSync(state).map(p => [p, statSync(join(state, p)).mtimeMs]),
    refs: repo.git("ls-remote", "origin"), working: repo.git("status", "--porcelain"),
    entries: paths.map(path => existsSync(path) && readFileSync(path, "utf8")),
    queue: listOutbox(outboxDir(common)), receipts: readdirSync(common).filter(name => name.startsWith("spec-driven-phase-note-")),
  };
}

async function heldPeer(fixture: Fixture) {
  const { native: { initial }, trace, run } = fixture;
  const before = trace();
  const original = initial.coverage;
  for (const state of ["unavailable", "verified-absent"] as const) {
    initial.coverage = [{ source: own.codex.source, state: "complete" }, { source: own.claude.source, state, reason: "offline" }];
    for (const args of [resume, [...resume, "1"]]) expect((await run(args, "resume")).ok).toBeFalse();
    expect(trace()).toEqual(before);
  }
  initial.coverage = original;
  const actor = initial.sessions[0]!;
  const prior = initial.sessions;
  initial.sessions = [...prior, { ...actor, ref: own.claude }];
  expect((await run(resume, "resume")).ok).toBeFalse();
  initial.sessions = prior;
  expect(trace()[2]!).toBeGreaterThan(before[2]!);
  expect(trace()[0]).toBe(before[0]);
  expect(trace().slice(3)).toEqual(before.slice(3));
  const port = fixture.observe("resume alpha", "first", "first");
  const missing = { ...port, project: { ...port.project, localJobs: [own.claude] } };
  const traceBeforeJob = trace();
  expect((await runCoordinationRequest(resume, undefined, missing)).ok).toBeFalse();
  expect(trace()).toEqual(traceBeforeJob);
  const checked = trace();
  for (const args of [["restart", "writers"], ["handoff", "alpha", "1"], ["join", "alpha"], ["reply", "execute", "alpha", "1"]])
    expect((await runCoordinationRequest(args, undefined, port)).ok).toBeFalse();
  expect(trace()).toEqual(checked);
  expect((await runCoordinationRequest(["resume", "alpha", "1"], undefined, port)).ok).toBeFalse();
}

export async function checkSharedPhase(repo: TestRepo, runners: PhaseRunners) {
  const fixture = await phaseFixture(repo, runners);
  const { run, cwd, target, native, runner, sends, unexpected } = fixture;
  await heldPeer(fixture);
  const deps = { ...native, runner };
  const status = await managedStatus(cwd, target, deps);
  if (!status.ok) throw Error(status.reason);
  expect(status.value).toContain(repo.git("rev-parse", "main").slice(0, 12));
  expect((await managedStatus(repo.root, target, deps)).ok).toBeFalse();
  const reads = fixture.trace()[1];
  const before = snapshot(repo, fixture);
  expect(before.entries.every(value => value === false)).toBeTrue();
  fixture.checkout.cwd = repo.root;
  expect((await run(resume, "resume")).ok).toBeFalse();
  fixture.checkout.cwd = cwd;
  fixture.env.CODEX_THREAD_ID = "another";
  expect((await run(resume, "resume")).ok).toBeFalse();
  fixture.env.CODEX_THREAD_ID = own.codex.id;
  const explicit = await run([...resume, "1"], "resume", undefined, "named");
  if (!explicit.ok) throw Error(JSON.stringify({ explicit, trace: fixture.trace(), unexpected }));
  const draft = await run(resume, "resume");
  if (!draft.ok || draft.value.kind !== "orientation") throw Error(JSON.stringify(draft));
  const { finalAnswer: question, commentary: table } = draft.value;
  expect(table).toContain("Phase 1");
  expect(table).toContain("Continue here.");
  expect(question).toContain(target.head);
  expect(question).toContain(cwd);
  expect(question).not.toMatch(/Pickup check|Reply “/);
  const reply = fixture.observe("resume alpha", "reply", "first", question);
  const confirm = (port: typeof reply) => runCoordinationRequest(["reply", ...resume], undefined, port);
  expect((await confirm({ ...reply, replyTo: "intervening" })).ok).toBeFalse();
  expect((await confirm({ ...reply, matchesAnswer: () => false })).ok).toBeFalse();
  expect((await confirm({ ...reply, env: { CODEX_THREAD_ID: "another" } })).ok).toBeFalse();
  expect((await run(resume, "confirm", question, "different")).ok).toBeFalse();
  expect((await run(resume, "confirm", question, "reply")).ok).toBeFalse();
  expect((await run([...resume, "1"], "confirm", question)).ok).toBeFalse();
  expect((await run(resume, "execute")).ok).toBeFalse();
  expect(snapshot(repo, fixture)).toEqual(before);
  expect(fixture.trace()[1]).toBe(reads);
  expect(sends).toEqual([]);
  const started = await run(resume, "confirm", question);
  if (!started.ok || started.value.kind !== "working") throw Error(JSON.stringify({ started, unexpected, sends }));
  expect(started.value.plan).toBe("joined");
  await feedback(fixture, "resume alpha", "reply", question);
  await checkUpdate(repo, fixture);
  expect(unexpected).toEqual([]);
}

export async function checkDirectPhase(repo: TestRepo, runners: PhaseRunners) {
  const fixture = await phaseFixture(repo, runners);
  const { run, unexpected, native, target, cwd, generation, runner, file } = fixture;
  const direct = await run(["execute", "alpha", "1"], "execute");
  if (!direct.ok || direct.value.kind !== "working") throw Error(JSON.stringify({ direct, unexpected }));
  expect(direct.value.plan).toBe("joined");
  await feedback(fixture, "execute alpha 1", "first");
  const { common, holder, own } = native;
  const entry = originalProof(cwd, { target, generation, shared: true, action: "execute" }, { runner, own, holder });
  if (!entry) throw Error("missing execution receipt");
  const request = { action: "feedback", target, generation, receipt: entry.receipt } as const;
  const scope = { selection: { ...fixture.pair, selectionId: "first" }, common, holder, request };
  expect(previousTurn(scope, file, readEntry(file + ".installed"))).toBe("first");
  const port = fixture.observe("execute alpha 1", "first", "first");
  const calls: string[] = [];
  port.completed = async () => { calls.push("completed"); return false; };
  port.matchesAnswer = () => { calls.push("answer"); return false; };
  port.matchesQuestion = () => { calls.push("question"); return false; };
  const tick = (id: string) => runCoordinationRequest(["phase", "tick", "alpha", "1", id, "--evidence", "src/alpha.ts"], undefined, port);
  fixture.sends.length = 0;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const before = remote("rev-parse", RECORD_REF);
  const claim = readFileSync(join(cwd, claimPath), "utf8");
  expect(await tick("1.1")).toMatchObject({ ok: true, value: { kind: "updated", plan: "joined", task: "1.1" } });
  const tip = remote("rev-parse", RECORD_REF);
  expect(remote("rev-parse", tip + "^")).toBe(before);
  const row = JSON.parse(remote("show", tip + ":" + phaseDocPath("alpha", "1")));
  expect(row.tasks[0]).toMatchObject({ done: true, doneBySession: { ref: own, host: holder.host },
    evidence: target.head + " on origin/" + target.branch + " · src/alpha.ts" });
  expect(row.tasks[1].done).toBeFalse();
  expect((await tick("1.1")).ok).toBeFalse();
  expect(fixture.sends).toEqual([tip + ":" + RECORD_REF]);
  expect(await tick("1.2")).toMatchObject({ ok: true, value: { kind: "updated", task: "1.2", complete: true } });
  const last = remote("rev-parse", RECORD_REF);
  expect(remote("rev-parse", last + "^")).toBe(tip);
  expect(fixture.sends).toEqual([tip + ":" + RECORD_REF, last + ":" + RECORD_REF]);
  expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(claim);
  expect(calls).toEqual([]);
  expect(unexpected).toEqual([]);
}

async function feedback(fixture: Fixture, request: string, turn: string, question?: string) {
  const port = fixture.observe(request, turn, "first", question);
  const target = { spec: "alpha", phase: "1" };
  const event = { hook_event_name: "PreToolUse", tool_name: "apply_patch", cwd: fixture.cwd, turn_id: turn,
    session_id: own.codex.id, tool_input: { command: "*** Begin Patch\n*** Update File: src/alpha.ts\n@@\n-old\n+new\n*** End Patch" } };
  const check = (change: Partial<typeof event> = {}) => managedEditFeedback(target, { ...event, ...change }, undefined, port);
  expect(await check({ turn_id: "wrong" })).toBeUndefined();
  expect(await check({ session_id: "different" })).toBeUndefined();
  const marker = fixture.file + ".installed";
  const text = readFileSync(marker, "utf8");
  writeFileSync(marker, text.replace(/"digest":"./, '"digest":"!'));
  try { expect(await check()).toBeUndefined(); } finally { writeFileSync(marker, text); }
  expect(await check()).toContain("Preserve alpha history");
}

export async function checkInterruptedPhase(repo: TestRepo, runners: PhaseRunners) {
  const fixture = await phaseFixture(repo, runners);
  const { file, sends, native, cwd, generation, target, runner } = fixture;
  const port = fixture.observe("execute alpha 1", "first", "first");
  const current = port.current;
  port.current = async () => !existsSync(file + ".success") && await current();
  const execute = () => runCoordinationRequest(["execute", "alpha", "1"], undefined, port);
  expect(await execute()).toMatchObject({ ok: false, status: "reconcile" });
  const entry = originalProof(cwd, { target, generation, shared: true, action: "execute" }, { ...native, runner });
  expect(entry?.receipt.registration.kind).toBe("registered");
  expect(readEntry(file + ".installed")).toBeUndefined();
  const before = snapshot(repo, fixture);
  sends.length = 0;
  port.current = current;
  expect((await execute()).ok).toBeFalse();
  expect(sends).toEqual([]);
  expect(snapshot(repo, fixture)).toEqual(before);
  expect(fixture.unexpected).toEqual([]);
}

export async function checkInterruptedChoice(repo: TestRepo, runners: PhaseRunners) {
  const fixture = await phaseFixture(repo, runners, "choice");
  const { run, git, native, target, file, sends, capture } = fixture;
  const draft = await run(resume, "resume");
  if (!draft.ok || draft.value.kind !== "orientation") throw Error(JSON.stringify(draft));
  const selected = entryFile(git, native.own, { ...target, phase: "2" });
  if (!selected.ok) throw Error(selected.reason);
  const path = selected.value;
  const reply = fixture.observe("resume alpha", "reply", "first", draft.value.finalAnswer);
  const attempt = () => runCoordinationRequest(["reply", ...resume], undefined, reply);
  for (const text of ["2?", "1 or 2", "context only", "wait", "yes, and sync"]) {
    capture.answer = text;
    expect((await attempt()).ok).toBeFalse();
    expect(sends).toBeEmpty();
  }
  capture.answer = "phase 2";
  const current = reply.current;
  reply.current = async () => !existsSync(path + ".success") && await current();
  expect(await attempt()).toMatchObject({ ok: false, status: "reconcile" });
  expect(readEntry(path + ".success")).toBeDefined();
  expect(readEntry(path + ".installed")).toBeUndefined();
  expect(readEntry(file)).toBeUndefined();
  const before = snapshot(repo, fixture);
  sends.length = 0;
  reply.current = current;
  for (const text of ["phase 2", "yes"]) {
    capture.answer = text;
    expect((await attempt()).ok).toBeFalse();
    expect(sends).toBeEmpty();
    expect(snapshot(repo, fixture)).toEqual(before);
  }
}

export async function checkPickupHold(repo: TestRepo, runners: PhaseRunners, plan: "paused" | "parked") {
  const fixture = await phaseFixture(repo, runners, plan);
  const before = snapshot(repo, fixture);
  for (const mode of ["resume", "execute"] as const) {
    expect((await fixture.run([mode, "alpha", "1"], mode)).ok).toBeFalse();
    expect(fixture.sends).toBeEmpty();
    expect(snapshot(repo, fixture)).toEqual(before);
  }
}
