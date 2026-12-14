import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { validAnswerRequest } from "../runtime/claude/active-answer";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import { createTree } from "./tree";

test("Claude answer requests accept one phase and cannot import the answer, gate decision, session or old question", () => {
  const request = { action: "answer", spec: "alpha", phase: "2a" };
  expect(validAnswerRequest(request)).toBeTrue();
  for (const change of [
    { action: "unpark" }, { spec: "../alpha" }, { phase: "phase-2a" }, { phase: "2a\n" },
    { text: "Yes" }, { approved: true }, { kind: "approval" }, { actor: "owner" }, { id: "q1" }, { questionVersion: "abc" },
  ]) expect(validAnswerRequest({ ...request, ...change })).toBeFalse();
});

test("the ordinary Claude reader keeps the typed request, final prompt and immediate answer on one CLI session", async () => {
  const tree = createTree("answer-cli-");
  try {
    const home = realpathSync(tree.root);
    const id = crypto.randomUUID();
    const cwd = home + "/pilot";
    const log = tree.write("projects/-pilot/" + id + ".jsonl", "");
    const turns = nativeTurns(log, cwd, id);
    const request = turns.user("answer alpha 2a");
    turns.final("Which option?");
    const reply = turns.user("Answer 1234567890abcdef Blue");
    const read = () => readPickupTurns(home, cwd, id, AbortSignal.timeout(1000));
    expect(await read()).toMatchObject({
      previous: { id: request, text: "answer alpha 2a", final: "Which option?" },
      current: { id: reply, text: "Answer 1234567890abcdef Blue" },
    });
    turns.final("Later.");
    turns.user("Answer 1234567890abcdef Blue", { turnOrigin: "sdk" });
    expect(await read()).toBeUndefined();
  } finally { tree.cleanup(); }
});
