import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { parseDoc } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { inspectCandidate } from "../runtime/codex/candidate";
import { cycleReaders } from "../runtime/codex/cycle-readers";
import { originalProof } from "../runtime/codex/entry-recovery";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { nativeEntry } from "../runtime/codex/native-execute-entry";
import { runPhaseNote, type PhaseNoteWriter } from "../runtime/codex/phase-note";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import type { phaseFixture } from "./shared-phase-fixture";

type Fixture = Awaited<ReturnType<typeof phaseFixture>>;

async function noteWriter(fixture: Fixture, question?: string) {
  const { cwd, target, generation, executionPath, native, installations, origin, file, runner, env } = fixture;
  const { own, holder, common } = native;
  const selectionId = question ? "note-reply" : "note";
  const { selection, ports } = fixture.turn(selectionId);
  const base = { cwd, target, generation, executionPath, shared: true, expectedOwn: own, revision: selection.revision } as const;
  const held = nativeEntry({ base, native, origin, file });
  if (!held || held.plan.kind !== "joined") throw Error("missing joined entry");
  const entry = originalProof(cwd, held.op, { own, holder, runner });
  if (!entry) throw Error("missing proof");
  const request = { action: "update", executionPath, target } as const;
  const current = async () => entry.current() && await ports.current();
  const readers = cycleReaders({ selection, holder, common, request }, { ...ports, current });
  const guarded = await readers(cwd, "codex");
  if (!guarded.ok) throw Error(guarded.reason);
  const deps = { ...guarded.value, installations, runner, inspectCandidate, now: () => new Date().toISOString() };
  const binding = ["same request", common, holder, base, entry.receipt];
  const writer: PhaseNoteWriter = { cwd, target, head: target.head, generation, recordHead: held.plan.recordHead,
    current, entry, binding, deps: { ...deps, env, now: () => new Date() }, unchanged: entry.current,
    matchesQuestion: text => text === question, matchesAnswer: text => text === "Yes, save the phase note" };
  return writer;
}

async function save(fixture: Fixture) {
  const note = "Updated handoff before progress.\n";
  const preview = await noteWriter(fixture);
  const draft = await runPhaseNote(preview, note, "question");
  if (!draft.ok || draft.value.kind !== "question") throw Error(JSON.stringify(draft));
  const reply = await noteWriter(fixture, draft.value.question);
  const saved = await runPhaseNote(reply, note, "reply");
  if (!saved.ok || saved.value.kind !== "saved") throw Error(JSON.stringify(saved));
  const { common } = fixture.native;
  const receipts = readdirSync(common).filter(name => name.startsWith("spec-driven-phase-note-"));
  expect(receipts).toHaveLength(1);
  const file = join(common, receipts[0]!);
  return { note, file, text: readFileSync(file, "utf8"), tip: saved.value.savedCommit };
}

async function duringDispatch(fixture: Fixture, reply: () => Promise<{ ok: boolean }>, interrupt: () => void) {
  const { native } = fixture;
  const original = native.refreshSessions;
  let interrupted = false;
  native.refreshSessions = async () => {
    if (!interrupted && existsSync(join(native.common, "spec-board/workspace.lock"))) {
      interrupted = true;
      interrupt();
    }
    return original();
  };
  try {
    expect((await reply()).ok).toBeFalse();
    expect(interrupted).toBeTrue();
  } finally { native.refreshSessions = original; }
}

async function verifyRefusals(fixture: Fixture, args: string[]) {
  const request = "update alpha 1";
  const preview = fixture.observe(request, "update", "update");
  const marker = fixture.file + ".installed";
  const text = readFileSync(marker, "utf8");
  writeFileSync(marker, text.replace('"turn":"reply"', '"turn":"stale"'));
  try { expect((await runCoordinationRequest(args, undefined, preview)).ok).toBeFalse(); }
  finally { writeFileSync(marker, text); }
  fixture.capture.completed = false;
  expect((await runCoordinationRequest(args, undefined, preview)).ok).toBeFalse();
  fixture.capture.completed = true;
  return request;
}

export async function checkUpdate(repo: TestRepo, fixture: Fixture) {
  const { native: { common, own, holder }, sends, unexpected, target } = fixture;
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const actor = { ref: own, host: holder.host };
  const claim = readFileSync(join(repo.dir, claimPath), "utf8");
  const saved = await save(fixture);
  const refs = origin("show-ref");
  sends.length = 0;
  const task = { spec: target.spec, phase: target.phase, task: "1.1", evidence: "src/alpha.ts" };
  const args = ["update", "alpha", "1", "--task", task.task, "--evidence", task.evidence];
  const request = await verifyRefusals(fixture, args);
  const update = () => runCoordinationRequest(args, undefined, fixture.observe(request, "update", "update"));
  expect((await runCoordinationRequest(["reply", ...args], undefined, fixture.observe(request, "other", "update"))).ok).toBeFalse();
  await duringDispatch(fixture, update, () => { fixture.f.selectionIds.codex = "steered"; });
  expect(fixture.f.selectionIds.codex).toBe("steered");
  try {
    await duringDispatch(fixture, update, () => renameSync(saved.file, saved.file + ".away"));
  } finally {
    if (existsSync(saved.file + ".away")) renameSync(saved.file + ".away", saved.file);
  }
  expect(origin("show-ref")).toBe(refs);
  expect(sends).toEqual([]);
  const done = await update();
  if (!done.ok) throw Error(JSON.stringify({ done, sends, unexpected }));
  expect(done.value).toMatchObject({ kind: "updated", progress: { checked: 1, total: 2, remaining: ["1.2"] } });
  const tip = origin("rev-parse", RECORD_REF);
  expect(origin("rev-parse", tip + "^")).toBe(saved.tip);
  expect(sends).toEqual([tip + ":" + RECORD_REF]);
  const doc = readPhaseDoc(parseDoc(origin("show", tip + ":" + phaseDocPath("alpha", "1")))).doc;
  expect(doc?.tasks[0]).toMatchObject({ done: true, doneBySession: actor, evidence: expect.stringContaining(task.evidence) });
  expect(doc?.tasks[1]?.done).toBeFalse();
  expect(doc?.handoff?.note).toBe(saved.note);
  expect(parseDoc(origin("show", tip + ":" + sessionDocPath(own)))).toMatchObject({ ...actor, mode: "execute" });
  expect(readFileSync(saved.file, "utf8")).toBe(saved.text);
  expect(readFileSync(join(repo.dir, claimPath), "utf8")).toBe(claim);
  expect(origin("show-ref")).toBe(refs.replace(saved.tip, tip));
  expect(listOutbox(outboxDir(common))).toEqual([]);
  expect(unexpected).toEqual([]);
}
