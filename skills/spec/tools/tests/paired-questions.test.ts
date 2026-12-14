import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedQuestion } from "../runtime/codex/paired-questions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";

test("question scope and a separate answer receipt are required before reading installed callers", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    expectedOwn: { source: LOCAL_CODEX, id: "session" }, executionPath: "/candidate/skills/spec/SKILL.md",
    revision: "sha256:" + "f".repeat(64), cwd: "/fixture",
    async read() { calls.push("select"); throw Error("unexpected selection"); },
  };
  const authorize = async () => { calls.push("authorize"); return { ok: true, value: true } as const; };
  const ask = {
    spec: "alpha", phase: "1", generation: crypto.randomUUID(), specVersion: "a".repeat(40), phaseVersion: "b".repeat(40),
    action: "ask", question: "What next?",
  } as const;
  const { action, question, ...target } = ask;
  const answer = { ...target, action: "answer", id: "q1", questionVersion: "c".repeat(40) } as const;
  const receipt = { binding: "invalid", questionTurn: "prompt", turn: "reply", userText: "Approve" };
  const unsupported = structuredClone(ask);
  Object.assign(unsupported, { action: "sync" });
  for (const request of [answer, unsupported, { ...ask, phase: "phase-1" }, { ...ask, spec: "../other" },
    { ...ask, generation: "" }, { ...ask, specVersion: "HEAD" }, { ...ask, phaseVersion: "HEAD" }]) {
    expect((await runPairedQuestion(input, request, { authorize })).ok).toBeFalse();
  }
  expect((await runPairedQuestion(input, ask, { authorize, receipt })).ok).toBeFalse();
  expect((await runPairedQuestion(input, { ...answer, questionVersion: "HEAD" }, { authorize, receipt })).ok).toBeFalse();
  for (const id of ["q0", "q01", "q9007199254740992", "q1/other"]) {
    expect((await runPairedQuestion(input, { ...answer, id }, { authorize, receipt })).ok).toBeFalse();
  }
  const claude = { ...input, expectedOwn: { source: CLAUDE_CODE_SOURCE, id: input.expectedOwn.id } };
  expect((await runPairedQuestion(claude, answer, { authorize, receipt })).ok).toBeFalse();
  expect(calls).toBeEmpty();
});
