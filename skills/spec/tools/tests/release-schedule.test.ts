import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { crewTick } from "../commands/crew/tick";
import type { TickWorld } from "../commands/crew/tick-world";
import type { Agent } from "./crew-fake-deps";
import type { PrDoc } from "../plan/docs/pr-doc";
import { readySet } from "../ready/ready-set";
import { boardFacts } from "../crew/wait-board";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";
import { joinedDocs, phaseDoc, prDoc, releaseRequest, sealedRelease, task } from "./record-factories";
import type { ReleaseRequest } from "../plan/docs/release-doc";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { planned, SPEC } from "./release-world";

const build = phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text: "Build the reader", done: true, evidence: "a".repeat(40) })] });
const check = phaseDoc({ id: "11a", code: false, needsMerged: ["11"], tasks: [task({ id: "11.2", text: "Read the installed version" })] });
const merges = [{ number: 7, head: "b", mergedSha: "c", tasks: ["11.1"] }];

describe("what a tick says about releases", () => {
  let tree: ReturnType<typeof crewTree>;
  beforeEach(() => { tree = crewTree(); });
  afterEach(() => tree.cleanup());
  const tick = async (world: Partial<TickWorld>, args: string[] = [], agents: Agent[] = []) => {
    const { fake, calls } = tickPorts(world, agents);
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

  test("after an external merge the check comes first, and its evidence starts the consumer once", async () => {
    const consumer = phaseDoc({ id: "12", pr: "B", needs: ["11a"] });
    const checked = { ...check, tasks: check.tasks.map((item) => ({ ...item, done: true, evidence: "2.98.0 installed, 2026-12-22" })) };
    const held = [prDoc({ group: "A", number: 7, state: "green" })];
    const world = (phases: PhaseDoc[], prs: PrDoc[] = []) => {
      const { plans, world: { plans: _needsGit, ...rest } } = planned(phases, ["A"], prs);
      const ready = readySet(rest.states!.get(SPEC)!, rest.nodes!).ready.filter(({ code }) => code).map(({ id, edges }) => readyRow({ spec: SPEC, phase: id, prGroup: edges.pr }));
      return { ...rest, ready, facts: boardFacts(plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() }) };
    };
    const [green, merged, recorded] = [world([build, check, consumer], held), world([{ ...build, merges }, check, consumer]), world([{ ...build, merges }, checked, consumer])];
    // An empty crew sleeps on these facts, so each step has to change them.
    expect(merged.facts).not.toEqual(green.facts);
    expect(recorded.facts).not.toEqual(merged.facts);
    tree.run({ spec: SPEC });
    expect((await tick(green)).launched).toEqual([]);
    expect((await tick(merged)).launched).toEqual([]);
    expect((await tick(recorded)).launched).toEqual([`${SPEC} 12`]);
    tree.run({ spec: SPEC, workers: 2, launched: [{ id: "n1", title: `${SPEC} execute 12`, at: "t" }] });
    expect((await tick(recorded, [], [agent("n1", "working", `${SPEC} execute 12`)])).launched).toEqual([]);
  });

  test("a merge that can't be matched to the work is a question, never a silent wait", async () => {
    tree.run({ spec: SPEC });
    const merged = [prDoc({ group: "A", number: 7, state: "merged", mergedSha: "c" })];
    expect((await tick(planned([build, check], ["A"], merged).world)).text).toContain("not proven to hold 11.1");
    // A background pass sees the proof but writes nothing: it asks for the tick that does.
    const owed = await tick({ ...planned([build, check], ["A"], merged).world, owedMerges: [{ spec: SPEC, number: 7, phases: ["11"] }] });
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

test("an empty crew wakes for each move of a release another machine made", () => {
  const facts = (release?: ReleaseRequest) => {
    const docs = joinedDocs(SPEC, [build, check], { specBranch: { cutFrom: "base", shipAlone: [] }, ...(release && { release }) });
    return boardFacts(planSourceOf({ kind: "read", live: true, view: viewOf(docs) }), { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  };
  const asked = releaseRequest();
  const steps = [undefined, asked, { ...asked, finish: ["12"] }, { ...asked, sealed: sealedRelease() }, { ...asked, sealed: sealedRelease({ head: "again" }) }, { ...asked, sealed: sealedRelease(), pr: 42 }].map(facts);
  expect(new Set(steps.map((step) => JSON.stringify([...step]))).size).toBe(steps.length);
});

test("a push onto the shared branch alone doesn't wake an empty crew", () => {
  const facts = (...pushes: { from: string; to: string; by: "sitter" }[]) => boardFacts(planned([build, check], ["A"], [], pushes).plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  expect(facts({ from: "base", to: "next", by: "sitter" })).toEqual(facts());
});
