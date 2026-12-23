import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { crewTick } from "../commands/crew/tick";
import type { TickWorld } from "../commands/crew/tick";
import { boardFacts } from "../crew/wait-board";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { specNode } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

const SPEC = "alpha";
const build = phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text: "Build the reader", done: true, evidence: "a".repeat(40) })] });
const check = phaseDoc({ id: "11a", code: false, needsMerged: ["11"], tasks: [task({ id: "11.2", text: "Read the installed version" })] });
const merges = [{ number: 7, head: "b", mergedSha: "c", tasks: ["11.1"] }];

function planned(phases: PhaseDoc[], shipAlone: string[] = [], prs: PrDoc[] = []) {
  const docs = { ...joinedDocs(SPEC, phases, { layout: 5, specBranch: { cutFrom: "base", shipAlone } }), ...Object.fromEntries(prs.map((doc) => [prDocPath(SPEC, doc.group), doc])) };
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
  const folder = { name: SPEC, dir: `/specs/${SPEC}` };
  const state = plans.state(folder);
  const world: Partial<TickWorld> = {
    plans, states: new Map([[SPEC, state]]), layouts: new Map([[SPEC, specLayout(state, { cutFrom: "base", shipAlone })]]),
    nodes: new Map([[SPEC, specNode({ spec: folder, status: "active", phases: plans.marks(SPEC) ?? [] })]]),
  };
  return { plans, world };
}

describe("what a tick says about releases", () => {
  let tree: ReturnType<typeof crewTree>;
  beforeEach(() => { tree = crewTree(); });
  afterEach(() => tree.cleanup());
  const tick = async (world: Partial<TickWorld>, args: string[] = []) => {
    const { fake, calls } = tickPorts(world, []);
    const root = realpathSync(tree.root);
    const text = await crewTick(root, ["--spec", SPEC, ...args], fastCrewDeps(root, { env }), fake);
    return { text, launched: calls.launched };
  };

  const looped = () => planned([build, check, phaseDoc({ id: "12", pr: "B", needs: ["11a"] }), phaseDoc({ id: "14", pr: "C" })]);

  test("a loop is shown with its path and the independent phase still starts", async () => {
    tree.run({ spec: SPEC, workers: 2 });
    const { plans: _reads, ...rest } = looped().world;
    const { text, launched } = await tick({ ...rest, ready: [readyRow({ spec: SPEC, phase: "14", prGroup: "C" })] });
    expect(text).toMatch(/Dead end · .*merge 11.*final PR.*12/);
    expect(text).toContain("crew direct");
    expect(launched).toEqual([`${SPEC} 14`]);
  });

  test("the loop is shown while nothing may start, and saved as delivered", async () => {
    const path = tree.run({ spec: SPEC });
    const { text, launched } = await tick(looped().world, ["--no-launch"]);
    expect(text).toContain("Dead end");
    expect(launched).toEqual([]);
    expect(readFileSync(path, "utf8")).toContain("Scheduling decisions");
  });

  test("an ordinary wait says nothing; a verified merge names who records the check", async () => {
    tree.run({ spec: SPEC });
    expect((await tick(planned([build, check], ["A"], [prDoc({ group: "A", number: 7, state: "green" })]).world)).text).not.toContain("11a");
    const { text } = await tick(planned([{ ...build, merges }, check], ["A"]).world);
    expect(text).toContain("Release check: alpha 11a can be verified now · anton-haskevych records it · 11.2 Read the installed version");
  });

  test("a merge that can't be matched to the work is a question, never a silent wait", async () => {
    tree.run({ spec: SPEC });
    const merged = [prDoc({ group: "A", number: 7, state: "merged", mergedSha: "c" })];
    expect((await tick(planned([build, check], ["A"], merged).world)).text).toContain("not proven to hold 11.1");
    // A background pass sees the proof but writes nothing: it asks for the tick that does.
    const owed = await tick({ ...planned([build, check], ["A"], merged).world, owedMerges: [{ spec: SPEC, number: 7 }] });
    expect(owed.text).toContain("A normal crew tick records it");
  });
});

test("an empty crew wakes when the merge is proven or the check is recorded", () => {
  const facts = (phases: PhaseDoc[]) => boardFacts(planned(phases, ["A"]).plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  expect(facts([build, check]).has("alpha 11 merge")).toBe(false);
  expect(facts([{ ...build, merges }, check]).get("alpha 11 merge")).toBe("verified");
  const added = { ...build, merges, tasks: [...build.tasks, task({ id: "11.3" })] };
  expect(facts([added, check]).has("alpha 11 merge")).toBe(false);
});
