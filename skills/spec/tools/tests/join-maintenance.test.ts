import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { parseCoordinationRequest } from "../runtime/codex/coordination-request";
import { runJoinMaintenance } from "../runtime/codex/join-maintenance";
import { matchingTicks } from "../runtime/codex/join-tree";
import { phaseDoc, questionDoc, specDoc, task } from "./record-factories";

test("join maintenance routes are disjoint from ordinary join and cannot supply approval or receipts", async () => {
  for (const action of ["tidy", "from-tree"]) {
    for (const argv of [["join", "alpha", "--" + action], ["reply", action]])
      expect(parseCoordinationRequest(argv)).toEqual({ kind: "maintenance", argv });
  }
  let calls = 0;
  const deny = async (): Promise<never> => { calls++; throw Error("unexpected discovery"); };
  for (const argv of [
    ["join", "alpha"], ["join", "alpha", "--tidy", "--from-tree"], ["join", "alpha", "--tidy", "--yes"],
    ["reply", "board"], ["reply", "tidy", "yes"], ["join", "alpha", "--from-tree", "--session", "other"],
    ["join", "../alpha", "--tidy"], ["join", "alpha", "--ticket", "receipt"],
  ]) expect((await runJoinMaintenance(argv, { codex: { source: LOCAL_CODEX, request: deny }, claude: { run: deny } })).ok).toBeFalse();
  expect(calls).toBe(0);
});

test("tree imports match ordinary open tasks by text and reject ambiguous or protected work", () => {
  const spec = specDoc({ name: "alpha" });
  const phase = phaseDoc({ tasks: [task({ text: "Write tests" }), task({ id: "1.2", text: "Publish" })] });
  const branch = "feat/alpha";
  const text = () => "- [x] Publish\n- [x] Write tests\n";
  const plan = { spec, phases: [phase] };
  expect(matchingTicks(plan, text, branch)).toEqual(["1.1", "1.2"]);
  expect(matchingTicks(plan, text, "feat/other")).toBeUndefined();
  expect(matchingTicks(plan, () => "- [x] Unknown\n", branch)).toEqual([]);
  expect(matchingTicks(plan, () => "- [x] Publish\n- [x] Publish\n", branch)).toBeUndefined();
  expect(matchingTicks(plan, () => "- [x] Publish\n- [ ] Publish\n", branch)).toBeUndefined();
  for (const extra of [
    { gate: "design" as const }, { deployed: "2026-12-10" }, { code: false },
    { tasks: [task({ text: "Publish", gate: true })] },
    { tasks: [...phase.tasks, task({ id: "1.3", text: "PUBLISH" })] },
  ]) expect(matchingTicks({ spec, phases: [{ ...phase, ...extra }] }, text, branch)).toBeUndefined();
  expect(matchingTicks({ ...plan, questions: [questionDoc({ about: "alpha#1" })] }, text, branch)).toBeUndefined();
  const protectedTask = phaseDoc({ tasks: [task({ text: "Gate: release" })] });
  expect(matchingTicks({ spec, phases: [protectedTask] }, () => "- [x] Gate: release\n", branch)).toBeUndefined();
});
