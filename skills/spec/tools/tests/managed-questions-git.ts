import { expect } from "bun:test";
import { hostname } from "node:os";
import { writeManagedQuestion, type QuestionDeps } from "../commands/managed-questions";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { claimant, claudeSource } from "./runtime-claim-factories";

export async function exchangeQuestion(repo: TestRepo, peer: WorkingCopy, runner: Runner) {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing record port");
  const spec = "alpha";
  const phase = "2";
  const file = questionDocPath(spec, "q1");
  const upgrade = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  expect(upgrade.kind).toBe("landed");
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const version = (path: string) => origin("rev-parse", RECORD_REF + ":" + path);
  const doc = (path: string) => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const main = origin("rev-parse", "main");
  const pins = {
    generation: crypto.randomUUID(), spec, phase,
    specVersion: version(specDocPath(spec)), phaseVersion: version(phaseDocPath(spec, phase)),
  };
  const claude = { source: claudeSource, id: claimant.id };
  const session = {
    sources: [claudeSource, claimant.source],
    verifyLease: () => ({ ok: true, value: true } as const),
  };
  const codex: QuestionDeps = {
    runner, now: () => new Date("2026-12-11T12:00:00Z"),
    boardSession: { ...session, own: claimant }, env: { CODEX_THREAD_ID: claimant.id },
  };
  const parked = await writeManagedQuestion(repo.dir, { ...pins, action: "park", question: "Which copy?" }, codex);
  expect(parked).toMatchObject({ ok: true, value: { kind: "landed", sha: origin("rev-parse", RECORD_REF) } });
  const host = hostname();
  const actor = { ref: claude, host };
  const target = { ...pins, action: "unpark", id: "q1", questionVersion: version(file) } as const;
  const answered = await writeManagedQuestion(peer.dir, target, {
    runner, now: codex.now, env: { CLAUDE_CODE_SESSION_ID: claude.id }, boardSession: { ...session, own: claude },
    readConfirmedAnswer: async () => ({ ok: true, value: { target, actor, by: "spec-tests", kind: "reply", text: "The short one" } }),
  });
  expect(answered).toMatchObject({ ok: true, value: { kind: "landed", sha: origin("rev-parse", RECORD_REF) } });
  expect(doc(file)).toMatchObject({
    askedBySession: { ref: claimant, host }, answer: { actor, text: "The short one", by: "spec-tests" },
  });
  expect(doc(sessionDocPath(claimant))).toMatchObject({ ref: claimant, host, spec });
  expect(doc(sessionDocPath(claude))).toMatchObject({ ref: claude, host, spec });
  expect(origin("rev-parse", "main")).toBe(main);
  expect(version(phaseDocPath(spec, phase))).toBe(pins.phaseVersion);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(peer.git("status", "--porcelain")).toBe("");
}
