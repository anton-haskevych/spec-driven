import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { describeWaiting } from "../runtime/codex/record-status";
import type { UnsentChange } from "../record/unsent";
import { LOCAL_CODEX } from "../runtime/sessions";

test("a change says whose it is and why it waits", () => {
  const actor = { ref: { source: LOCAL_CODEX, id: "editor" }, host: hostname() };
  const change: UnsentChange = { id: 4, command: "tick", args: {}, actor, held: true, problem: "a release holds the branch", commonDir: "/crm/.git", marker: "m", madeAt: 0 };
  expect(describeWaiting(change, actor)).toMatchObject({ n: 4, mine: true, status: "waits", reason: "a release holds the branch" });
  expect(describeWaiting({ ...change, held: false }, { ...actor, host: "elsewhere" })).toMatchObject({ mine: false, status: "unsent" });
});
