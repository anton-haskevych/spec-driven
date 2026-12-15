import { expect, test } from "bun:test";
import { numberedArgs, numberedHost, numberedTurn, previewArgs } from "../launch/numbered-choice";
import { runInteractiveController } from "../runtime/codex/interactive-controller";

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

test("the multi-row parser accepts two or three distinct row numbers with one host", async () => {
  for (const args of [["2", "1"], ["3", "1", "2"], ["start", "2", "and", "3"], ["start", "1", "and", "3", "and", "2"]]) {
    for (const host of [undefined, "codex", "claude"] as const) {
      const input = [...args, ...(host ? ["--host", host] : [])];
      const argv = ["next", ...input];
      expect(previewArgs(argv)).toEqual({ numbers: args.filter(a => /^[1-3]$/.test(a)), text: input.join(" "), host });
      expect(numberedArgs(argv)).toBeUndefined();
      for (const prefix of ["reply", "reconcile"]) {
        expect(previewArgs([prefix, ...argv])).toBeUndefined();
        if (prefix === "reply") expect(await runInteractiveController([prefix, ...argv])).toMatchObject({ ok: false, status: "blocked" });
      }
    }
  }
});

test("a menu never accepts duplicate rows, approval text or injected authority", async () => {
  for (const args of [
    ["next"], ["next", "0"], ["next", "4"], ["next", "01"], ["next", "1 "],
    ["next", "1", "2", "--confirmed"], ["next", "1", "2", "Yes, launch"],
    ["next", "1", "1"], ["next", "1,2"], ["next", "1 and 2"], ["reply", "next", "1", "Yes, launch"],
    ["next", "1", "2", "3", "1"], ["next", "start", "1", "2"], ["next", "1", "2", "--hold"],
    ["next", "1", "2", "--host", "other"], ["next", "start", "1", "and", "1"], ["next", "0", "2"],
    ["reply", "reply", "next", "1"], ["next", "1", "--host", "Claude"], ["next", "2", "--host=codex"],
    ["next", "2", "--host", "codex", "--host", "claude"], ["reconcile", "next", "3", "--turn", "id"],
    ["next", "1", "--cwd", "/work"], ["next", "2", "--menu", "forged"], ["next", "1", "--hold"],
    ["reply", "handoff", "checkout", "1", "--receipt", "x"], ["reply", "handoff", "checkout", "phase-1"],
  ]) {
    expect(numberedArgs(args)).toBeUndefined();
    expect(previewArgs(args)).toBeUndefined();
    expect(await runInteractiveController(args)).toMatchObject({ ok: false, status: "blocked" });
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
