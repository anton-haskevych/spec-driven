import { expect, test } from "bun:test";
import { parseQuestionRequest, runQuestionRequest } from "../runtime/codex/question-request";
import { LOCAL_CODEX } from "../hooks/codex-scope";

test("question entry keeps ask and park distinct and accepts text only when opening a question", () => {
  for (const action of ["ask", "park"]) {
    expect(parseQuestionRequest([action, "alpha", "2a", "Proceed?", "Wait"])).toEqual({
      action, spec: "alpha", phase: "2a", question: "Proceed?", recommend: "Wait",
    });
  }
  for (const action of ["answer", "unpark"]) {
    expect(parseQuestionRequest([action, "alpha", "2a"])).toEqual({ action, spec: "alpha", phase: "2a" });
  }
});

test("question entry refuses supplied answers and authority before discovery", async () => {
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected catalog access"); };
  for (const args of [
    [], ["answer", "alpha", "1", "Accept"], ["unpark", "alpha", "1", "--yes"], ["answer", "alpha", "phase-2"],
    ["park", "alpha", "2"], ["park", "../bad", "2", "Approve?"], ["park", "alpha", "1", "A\nB"],
    ["ask", "alpha", "2"], ["ask", "alpha", "2", "Proceed?", "Wait", "--yes"],
    ["park", "alpha", "1", "\ud800"], ["park", "alpha", "1", "Ship?", "yes", "session"],
    ["reply", "question", "Approve gate 123"], ["reply", "question", "--actor", "another"],
  ]) {
    expect(parseQuestionRequest(args)).toBeUndefined();
    expect((await runQuestionRequest(args, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

test("an exact answer or unpark carries the question ID and optional reviewed blob", () => {
  const version = "a".repeat(40);
  for (const action of ["answer", "unpark"]) {
    const args = [action, "alpha", "q17"];
    const expected = { action, spec: "alpha", id: "q17" };
    expect(parseQuestionRequest([...args, "--if-version", version])).toEqual({ ...expected, ifVersion: version });
    expect(parseQuestionRequest(args)).toEqual(expected);
    for (const id of ["q0", "q01", "q9007199254740992", "q1/2", "Q1", "q1\n"])
      expect(parseQuestionRequest([action, "alpha", id])).toBeUndefined();
    for (const extra of [["yes"], ["--if-version", "HEAD"], ["--if-version", version, "yes"], ["--actor", "me"]])
      expect(parseQuestionRequest([...args, ...extra])).toBeUndefined();
  }
});
