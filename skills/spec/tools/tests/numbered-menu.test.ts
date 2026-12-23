import { expect, test } from "bun:test";
import { numberedArgs, numberedHost, numberedTurn } from "../launch/numbered-choice";

test("a numbered launch uses a single plain selection and keeps the chosen host across stages", () => {
  for (const stage of ["question", "reply", "reconcile"] as const) {
    const prefix = stage === "question" ? [] : [stage];
    for (const number of ["1", "2", "3"]) {
      const args = [...prefix, "next", number];
      expect(numberedArgs(args)).toEqual({ stage, number, text: number });
      for (const host of ["codex", "claude"] as const)
        expect(numberedArgs([...args, "--host", host])).toEqual({ stage, number, host, text: number + " --host " + host });
    }
  }
});

test("a preview cannot authorize dispatch, include a different row, or transfer the selected host", () => {
  const preview = { choice: "start 2 and 1 --host claude", binding: "c".repeat(64), question: "d".repeat(64) };
  const turn = { handoff: "handoff checkout 3a", binding: "a".repeat(64), menu: "b".repeat(64), choice: "2", preview };
  expect(numberedTurn(turn)).toBeTrue();
  expect(numberedHost(turn)).toBe("claude");
  expect(numberedTurn({ ...turn, choice: "1 --host claude" })).toBeTrue();
  for (const choice of ["3", "2 1", "1 --host codex", "Yes, launch"]) expect(numberedTurn({ ...turn, choice })).toBeFalse();
  for (const change of [{ choice: "1" }, { choice: "2 2" }, { binding: "short" }, { question: "" }, { approved: true }])
    expect(numberedTurn({ ...turn, preview: { ...preview, ...change } })).toBeFalse();
});

test("a numbered turn binds a canonical handoff, full pins and one exact reply", () => {
  const turn = { handoff: "handoff checkout 3a", binding: "a".repeat(64), menu: "b".repeat(64), choice: "2 --host codex" };
  expect(numberedTurn(turn)).toBeTrue();
  for (const changed of [
    { handoff: "execute checkout 3a" }, { handoff: "handoff ../checkout 3a" }, { handoff: "handoff checkout" },
    { handoff: "handoff checkout 3a extra" }, { handoff: "handoff checkout phase-3a" }, { binding: "short" },
    { confirmations: ["a".repeat(64), "b".repeat(64)] },
    { menu: "x".repeat(64) }, { choice: "2 --host claude " }, { choice: "next 2" }, { choice: "1 2" }, { approved: true },
  ]) expect(numberedTurn({ ...turn, ...changed })).toBeFalse();
});
