import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { timedOutAfter, type RunOptions, type Runner, type RunResult } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { readRecord, recordReadPortOn } from "../record/read";
import { fakeRecord, viewOf } from "./fake-record";
import { fetchRecordTip } from "../record/ref";

type Call = { argv: readonly string[]; options?: RunOptions };

function scripted(reply: (argv: readonly string[]) => RunResult): Runner & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    run(argv, options) {
      if (argv[1] === "symbolic-ref") return { code: 1, stdout: "", stderr: "" };
      if (argv[1] === "for-each-ref") return { code: 0, stdout: "", stderr: "" };
      calls.push({ argv, ...(options ? { options } : {}) });
      return reply(argv);
    },
  };
}

const gitVerb = (call: Call) => call.argv[1];

describe("fetchRecordTip", () => {
  const sha = "a".repeat(40);
  const advertised = { code: 0, stdout: sha + "\t" + RECORD_REF + "\n", stderr: "" };

  test("a cold clone reuses a confirmed snapshot without claiming it fetched anything", () => {
    const runner = scripted(argv => argv[1] === "ls-remote" ? advertised : { code: 1, stdout: "", stderr: "no objects" });
    const port = recordReadPortOn(gitAt("/w", runner), fakeRecord());
    const view = viewOf({ "x.json": { done: true } }, { kind: "at", sha });
    const read = readRecord({ ...port, shared: () => ({ view, readAt: 1, unsent: [] }) }, { from: "origin", now: new Date() });
    expect(read).toMatchObject({ kind: "read", live: true, view });
    expect(runner.calls.map(gitVerb)).toEqual(["ls-remote"]);
  });

  test.each([undefined, 3000])("the first transfer is bounded and respects a short caller deadline %p", (limit) => {
    const runner = scripted(argv => argv[1] === "ls-remote" ? advertised : { code: 1, stdout: "", stderr: argv[1] === "fetch" ? timedOutAfter(limit ?? 30000) : "missing" });
    expect(fetchRecordTip(gitAt("/w", runner), limit).kind).toBe("offline");
    const transfer = runner.calls.find(c => gitVerb(c) === "fetch");
    expect(transfer?.argv.at(-1)).toBe(sha);
    expect(transfer?.options?.timeoutMs).toBe(limit ?? 30000);
    expect(runner.calls.filter(c => gitVerb(c) === "ls-remote")).toHaveLength(1);
  });

  test("a listing timeout does not start another network call", () => {
    const runner = scripted(() => ({ code: 1, stdout: "", stderr: timedOutAfter(3_000) }));
    expect(fetchRecordTip(gitAt("/w", runner), 3_000)).toEqual({ kind: "offline", reason: timedOutAfter(3_000) });
    expect(runner.calls.map(gitVerb)).toEqual(["ls-remote"]);
    expect(runner.calls[0]?.options?.timeoutMs).toBe(3_000);
  });

  test("an absent board needs no transfer", () => {
    const runner = scripted((argv) => (argv[1] === "ls-remote" ? { code: 2, stdout: "", stderr: "" } : { code: 128, stdout: "", stderr: "fatal: couldn't find remote ref" }));
    expect(fetchRecordTip(gitAt("/w", runner))).toEqual({ kind: "absent" });
    expect(runner.calls.map(gitVerb)).toEqual(["ls-remote"]);
    expect(runner.calls[0]?.options?.timeoutMs).toBe(10_000);
  });
});
