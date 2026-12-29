import { afterEach, expect, test } from "bun:test";
import { previewCrew } from "../commands/crew/preview-crew";
import { tickCrew } from "../commands/crew/tick-crew";
import { markRequiredChecks } from "../graph/nodes";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { aboutPhase } from "../questions/question-doc";
import { boardInputs, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

async function dependent(consumer: Partial<PhaseDoc>, producers = [phaseDoc({ tasks: [task({ done: true })] })]) {
  const f = crew = await crewInHub();
  const target = phaseDoc({ pr: "A", ...consumer });
  const layout = 8, specBranch = { cutFrom: f.git.head, shipAlone: ["A"] };
  const published = { status: "active", owner: f.runs()[0]!.runner, approved: false };
  function board() {
    const approval = questionDoc({ about: aboutPhase("alpha", "1", "1.2"), kind: "gate",
      answer: { text: "Approved", by: "Anton", at: "2026-10-01T00:00:00Z" } });
    const view = viewOf({ ...joinedDocs("alpha", [target], { layout, specBranch, owner: published.owner }),
      ...joinedDocs("beta", producers, { layout, status: published.status }),
      ...(published.approved && { [questionDocPath("alpha", "q1")]: approval }) });
    const plans = planSourceOf({ kind: "read", live: true, view });
    const fixtures = ["alpha", "beta"].map(name => {
      const { node } = specFixture(name);
      const fields = plans.fields(name)!;
      node.phases = plans.marks(name)!;
      node.specBranch = fields.specBranch;
      node.status = fields.status;
      node.meta.owner = fields.owner;
      return { node, state: { ...plans.state(node.spec, () => undefined), reviewed: true } };
    });
    markRequiredChecks(new Map(fixtures.map(({ node }) => [node.spec.name, node])));
    return boardInputs(fixtures, { plans, sessions: { ok: true, value: [] } });
  }
  f.deps.observeBoard = async () => ({ ok: true, value: board() });
  return { ...f, target, producers, published, board,
    start: () => f.launch("execute", "alpha", "1"),
    schedule: () => tickCrew(f.root, ["--spec", "alpha"], f.crews, f.deps),
    preview: () => previewCrew(f.root, "alpha", f.crews, f.deps, { board: board() }) };
}

test("preview, tick and named launch all wait for the design approval before implementation", async () => {
  const f = await dependent({ gate: "design", tasks: [task(), task({ id: "1.2", text: "Gate: accept the design" })] });
  expect(await f.preview()).toContain("approval required for 1.2");
  await f.schedule();
  expect(await f.start()).toContain("approval required for 1.2");
  expect(f.workers()).toBeEmpty();
  f.published.approved = true;
  expect(await f.preview()).toContain("Crew picks 1");
  expect(await f.start()).toContain("Launched:");
  expect(f.sent()).toBe(1);
});
