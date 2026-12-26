import { expect, test } from "bun:test";
import { statusDue, workedPhases } from "../close/plan-facts";
import { isFinished } from "../graph/nodes";
import { specNode } from "./factories";
import { joinedPhaseMarks } from "../plan/state-source";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { joinedSpecState } from "../plan/state-source";
import { RECORD_LAYOUT } from "../record/layout";
import { phaseDoc, questionDoc, specDoc, task } from "./record-factories";

const NOTE = { by: "s1", at: "2026-12-23T10:00:00Z", note: "Go on with b" };
const planOf = (phases: PhaseDoc[], status?: string) => ({ spec: specDoc({ name: "x", layout: RECORD_LAYOUT, phases: phases.map(({ id }) => id), ...(status && { status }) }), phases });
const spec = { name: "x", dir: "/nowhere/x" };
const has = (phase: string) => ({ spec: "x", phase });

test("a phase is done when nothing is left to do and nobody is asked, also while its tick waits for a release", () => {
  const plan = { ...planOf([
    phaseDoc({ id: "1", tasks: [task({ id: "1.1", done: true, unpushed: true })] }),
    phaseDoc({ id: "2", tasks: [task({ id: "2.1", done: true }), task({ id: "2.2" })], handoff: NOTE }),
    phaseDoc({ id: "3", tasks: [task({ id: "3.1", done: true })] }),
  ]), questions: [questionDoc({ id: "q1", about: "x#3" })] };
  const worked = workedPhases("x", joinedSpecState(spec, () => undefined, plan), plan, { held: [has("1"), has("2"), has("3"), has("pr-A"), { spec: "y", phase: "9" }], released: [has("2")] });
  expect(worked.map(({ id, isHeld, isPr, isDone, hasNote, tasks }) => [id, isHeld, isPr, isDone, hasNote, tasks.done, tasks.total])).toEqual([
    ["1", true, false, true, false, 1, 1], ["2", true, false, false, true, 1, 2],
    // The question is no note for whoever goes on.
    ["3", true, false, false, false, 1, 1], ["pr-A", true, true, false, false, 0, 0],
  ]);
});

test("a spec is active with its first task, and done only when the last release and non-code work finish", () => {
  const done = phaseDoc({ id: "1", pr: "A", tasks: [task({ id: "1.1", done: true })] }), open = phaseDoc({ id: "2", pr: "A", tasks: [task({ id: "2.1" })] });
  expect(statusDue(planOf([open]), [])).toBeUndefined();
  expect(statusDue(planOf([done, open], "draft"), [])).toBe("active");
  expect(statusDue(planOf([done], "active"), [])).toBeUndefined();
  const live = { ...done, deployed: "2026-12-01" };
  expect(statusDue(planOf([live, { ...open, code: false }], "active"), [])).toBeUndefined();
  const closed = (phase: PhaseDoc) => isFinished(specNode({ status: "active", phases: joinedPhaseMarks(planOf([phase])) }));
  expect(closed(done)).toBeFalse();
  expect(closed(live)).toBeTrue();
  expect(closed({ ...open, deployed: live.deployed })).toBeFalse();
  expect(isFinished(specNode({ phases: [{ id: "1", done: true, deployed: false }] }))).toBeTrue();
  expect(statusDue(planOf([live, phaseDoc({ id: "3", code: false, tasks: [task({ id: "3.1", done: true })] })], "active"), [])).toBe("done");
  for (const status of ["paused", "abandoned", "good-enough", "done"]) expect(statusDue(planOf([live], status), [])).toBeUndefined();
  expect(statusDue(planOf([live], "active"), ["active", "shipped"]), "a word this project doesn't have").toBeUndefined();
});

test("live code can close with an ask or unused check, while setup, design and named checks still count", () => {
  const live = phaseDoc({ deployed: "2026-12-01", tasks: [task({ done: true })] });
  const check = phaseDoc({ id: "2", work: "check", code: false });
  const ask = phaseDoc({ id: "3", work: "ask", code: false });
  const due = (...rest: PhaseDoc[]) => statusDue(planOf([live, ...rest], "active"), []);
  expect(due(ask)).toBe("done");
  expect(due(check)).toBe("done");
  expect(due({ ...check, work: "setup" })).toBeUndefined();
  expect(due({ ...check, work: "design" })).toBeUndefined();
  const waiting = { ...ask, needs: ["2"] };
  expect(due(check, waiting)).toBeUndefined();
  expect(due(check, { ...waiting, tasks: [task({ id: "3.1", done: true })] })).toBe("done");
});
