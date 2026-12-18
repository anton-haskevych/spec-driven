import { describe, expect, test } from "bun:test";
import { workerChange, workerFacts, rosterSnapshot } from "../crew/roster";
import type { Agent } from "../sessions/agents";

const agent = (id: string, state: Agent["state"], waitingFor?: string): Agent => ({
  id,
  sessionId: `${id}-full`,
  cwd: "/trees/x",
  kind: "background",
  state,
  ...(waitingFor ? { waitingFor } : {}),
});

describe("rosterSnapshot", () => {
  test("one line per launched id, in the roster wait's format; other sessions are ignored", () => {
    const snapshot = rosterSnapshot([agent("a1", "working"), agent("b2", "blocked", "permission prompt"), agent("zz", "done")], ["a1", "b2"]);
    expect([...snapshot.entries()]).toEqual([
      ["a1", "a1 working"],
      ["b2", "b2 blocked (permission prompt)"],
    ]);
  });
});

test("a retained terminal hold sleeps until the original job changes or disappears", () => {
  const terminal = agent("a1", "done");
  const ids = ["a1", "b2"];
  const before = workerFacts([terminal, agent("b2", "working")], ids).facts;
  expect(workerChange(before, [terminal, agent("b2", "working")], ids)).toEqual([]);
  expect(workerChange(before, [agent("b2", "done")], ids)).toEqual(["a1 gone", "b2 done"]);
  expect(workerChange(before, [{ ...terminal, sessionId: "replacement" }, agent("b2", "working")], ids)).toEqual(["a1 done"]);
});
