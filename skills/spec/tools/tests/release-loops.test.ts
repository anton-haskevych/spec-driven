import { describe, expect, test } from "bun:test";
import { parsePhaseEdges } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { specLayout } from "../pr/groups";
import { proposedShipAlone } from "../ready/independent-groups";
import { deliveryFinding } from "../ready/delivery";
import { readySet } from "../ready/ready-set";
import { releaseLoops } from "../ready/release-graph";
import { phaseState, specNode } from "./factories";

const phase = (id: string, edges: Record<string, unknown>, overrides: Partial<PhaseState> = {}) =>
  phaseState({ id, edges: parsePhaseEdges({ needs: [], ...edges }), ...overrides });
const spec = (phases: PhaseState[], name = "checkout"): SpecState => ({ spec: { name, dir: "/specs/" + name }, hasProgress: true, phases });
const alone = (...groups: string[]) => ({ cutFrom: "base", shipAlone: groups });
const noNodes = new Map<string, SpecNode>();

const release = (eleven: Partial<PhaseState> = { done: true }) => spec([
  phase("11", { pr: "A" }, eleven),
  phase("11a", { "needs-merged": ["11"] }, { code: false }),
  phase("12", { needs: ["11a"], pr: "B" }),
  phase("13", { "needs-merged": ["11"], pr: "B" }),
  phase("14", { pr: "C" }),
]);

describe("a check that needs the merge", () => {
  test("loops through the release that carries both the work and its consumer", () => {
    const state = release();
    const [loop] = releaseLoops(state, noNodes, specLayout(state, alone()));
    expect(new Set(loop?.path)).toEqual(new Set(["11a", "merge 11", "final PR", "12"]));
    expect(loop?.phases.toSorted()).toEqual(["11a", "12"]);
  });

  test("is an ordinary wait once the producer ships alone", () => {
    const state = release();
    const layout = specLayout(state, alone("A"));
    expect(releaseLoops(state, noNodes, layout)).toEqual([]);
    expect(deliveryFinding(state, noNodes, layout)).toContain("merge of 11");
  });

  test("holds every consumer until the merge is proven and never the independent phase", () => {
    const ready = (state: SpecState) => readySet(state, noNodes).ready.map(p => p.id);
    expect(ready(release())).toEqual(["14"]);
    expect(ready(release({ done: true, merged: true }))).toEqual(["11a", "13", "14"]);
    expect(readySet(release(), noNodes).waiting.find(w => w.phase.id === "13")?.reasons).toEqual(["needs merged 11"]);
  });
});

test("a later loop is found while an earlier phase can still start", () => {
  const state = spec([
    phase("1", { pr: "A" }),
    phase("2", { needs: ["1"], pr: "A" }),
    phase("3", { "needs-deployed": ["2"], pr: "A" }),
  ]);
  expect(readySet(state, noNodes).ready.map(p => p.id)).toEqual(["1"]);
  expect(releaseLoops(state, noNodes, specLayout(state, alone()))[0]?.phases).toContain("3");
});

test("a loop through another spec is traced, and an unreadable neighbor stays unknown", () => {
  const own = spec([phase("1", { needs: ["billing#4"], pr: "A" })]);
  const billing = spec([phase("4", { "needs-merged": ["checkout#1"], pr: "Z" })], "billing");
  const nodes = new Map([own, billing].map(state => [state.spec.name, specNode({ spec: { name: state.spec.name, dir: "" },
    phases: state.phases.map(({ id, done, deployed }) => ({ id, done, deployed })) })]));
  const neighbors = (name: string) => name === "billing" ? { state: billing, layout: specLayout(billing) } : undefined;
  const layout = specLayout(own, alone());
  expect(releaseLoops(own, nodes, layout, neighbors)[0]?.phases.toSorted()).toEqual(["1", "billing#4"]);
  expect(releaseLoops(own, nodes, layout)).toEqual([]);
  expect(deliveryFinding(own, nodes, layout)).toContain("confirm external completion");
});

test("a deployed phase with an open task earns no credit until the task moves", () => {
  const state = spec([phase("1", {}, { done: true, deployed: true, merged: true, openAfterDeploy: true }), phase("2", { needs: ["1"] })]);
  expect(readySet(state, noNodes).waiting[0]?.reasons.join()).toContain("1");
});

describe("proposedShipAlone", () => {
  test("names only the groups that remove a loop", () => {
    expect(proposedShipAlone(release(), noNodes)).toEqual(["A"]);
    const harmless = spec([phase("1", { pr: "A" }), phase("1a", { "needs-merged": ["1"] }, { code: false }), phase("2", { pr: "B" })]);
    expect(proposedShipAlone(harmless, noNodes)).toEqual([]);
  });

  test("proposes nothing when the consumer is in the producer's own group", () => {
    const state = spec([phase("1", { pr: "A" }), phase("2", { "needs-merged": ["1"], pr: "A" })]);
    expect(proposedShipAlone(state, noNodes)).toEqual([]);
    expect(releaseLoops(state, noNodes, specLayout(state, alone("A")))).not.toEqual([]);
  });
});
