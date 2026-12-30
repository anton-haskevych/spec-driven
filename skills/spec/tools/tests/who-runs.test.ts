import { expect, test } from "bun:test";
import { WORK_KINDS, isCode, type WorkKind } from "../core/work-kind";
import { refusalText, whyNoWorker, type StartedBy, type WorkerPlace } from "../ready/who-runs";
import { phaseEdges, phaseState } from "./factories";

const phase = (work: WorkKind | undefined, extra: Parameters<typeof phaseState>[0] = {}) => phaseState({ id: "9", code: work !== undefined && isCode(work), ...(work && { work }), ...extra });
const asked = (work: WorkKind | undefined, place: WorkerPlace, by: StartedBy, extra?: Parameters<typeof phaseState>[0]) => {
  const refusal = whyNoWorker("tags", phase(work, extra), { place, by, direct: "crew direct --spec tags " });
  return refusal && refusalText(refusal);
};
const kindsThatRun = (place: WorkerPlace, by: StartedBy, extra?: Parameters<typeof phaseState>[0]) => [...WORK_KINDS, undefined].filter((work) => asked(work, place, by, extra) === undefined);

test("code, setup and checks start here by themselves, code and checks also in the cloud, setup there only when named", () => {
  expect(kindsThatRun("here", "itself")).toEqual(["code", "setup", "check"]);
  expect(kindsThatRun("here", "named")).toEqual(["code", "setup", "check"]);
  expect(kindsThatRun("cloud", "itself")).toEqual(["code", "check"]);
  expect(kindsThatRun("cloud", "named")).toEqual(["code", "setup", "check"]);
  expect(kindsThatRun("cloud", "named", { cloud: false })).toEqual([]);
});

test.each(["needsMerged", "needsDeployed"] as const)("setup and checks with %s start only when named, code by itself", (wait) => {
  const edges = phaseEdges({ [wait]: ["1"] });
  for (const place of ["here", "cloud"] as const) {
    expect(kindsThatRun(place, "itself", { edges })).toEqual(["code"]);
    expect(kindsThatRun(place, "named", { edges })).toEqual(["code", "setup", "check"]);
  }
  expect(asked("check", "here", "itself", { edges })).toEndWith("Next: crew launch execute tags 9");
});

test("a refusal says what to do next", () => {
  expect(asked(undefined, "here", "named")).toBe("its kind is missing, so nobody knows who can do it. Next: read the phase, then crew direct --spec tags phase set tags 9 --work <setup|check|ask>. Use ask if a person has to do it");
  expect(asked("ask", "here", "named")).toBe("it is an ask, which a person answers. Next: put it to the user in Needs you");
  expect(asked("design", "here", "named")).toBe("it is design work, which needs a conversation. Next: tell the user it is ready");
  expect(asked("setup", "cloud", "itself")).toBe("it is setup, which goes to the cloud only when somebody names it. Next: crew launch execute tags 9 --cloud");
});
