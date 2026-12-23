import { describe, expect, test } from "bun:test";
import { boardScope, boardSpecOffered, inScope, scopeWorld } from "../crew/scope";
import { specLayout } from "../pr/groups";
import { phaseState } from "./factories";
import { readyRow, specFixture } from "./board-factories";
import { questionDoc } from "./record-factories";

const question = (spec: string) => ({ ...questionDoc({ id: `q-${spec}` }), spec, version: "v1" });
const world = { ready: [readyRow({ spec: "alpha", phase: "1" }), readyRow({ spec: "beta", phase: "2" }), readyRow({ spec: "alpha", phase: "3" })], questions: [question("alpha"), question("beta")], other: "kept" };

describe("scopeWorld", () => {
  test("a spec crew keeps only its spec's ready rows and questions", () => {
    const scoped = scopeWorld(world, { spec: "alpha" });
    expect(scoped.ready.map((row) => `${row.spec} ${row.phase}`)).toEqual(["alpha 1", "alpha 3"]);
    expect(scoped.questions?.map((row) => row.spec)).toEqual(["alpha"]);
    expect(scoped.other).toBe("kept");
  });

  test("the whole-board crew drops every overseen spec, and with none overseen the world is unchanged", () => {
    expect(scopeWorld(world, { overseen: new Set(["alpha"]) }).ready.map((row) => row.spec)).toEqual(["beta"]);
    expect(scopeWorld(world, { overseen: new Set() })).toBe(world);
  });

  test("the whole-board crew leaves alone every spec with a crew of its own or in spec-branch mode", () => {
    const state = (name: string) => ({ spec: { name, dir: `/s/${name}` }, hasProgress: true, phases: [phaseState({ id: "1", edges: { declared: true, needs: [], needsMerged: [], needsDeployed: [], sameFilesAs: [], pr: "A" } })] });
    const layouts = new Map([
      ["lanes", specLayout(state("lanes"), { cutFrom: "c0ffee", shipAlone: [] })],
      ["plain", specLayout(state("plain"))],
    ]);
    expect([...boardScope([{ spec: "watched" }], layouts).overseen].sort()).toEqual(["lanes", "watched"]);
  });

  test("inScope answers the same question for one spec name", () => {
    expect([inScope("alpha", { spec: "alpha" }), inScope("beta", { spec: "alpha" }), inScope("alpha", { overseen: new Set(["alpha"]) }), inScope("beta", { overseen: new Set(["alpha"]) })]).toEqual([true, false, false, true]);
  });
});

test("both schedulers limit board work to current specs offered to this runner", () => {
  const { node } = specFixture("alpha");
  expect(boardSpecOffered(node, "anton")).toBeTrue();
  for (const status of ["paused", "abandoned", "done", "good-enough"]) {
    expect(boardSpecOffered({ ...node, status }, "anton")).toBeFalse();
  }
  for (const meta of [{ owner: "other" }, { ownerInvalid: true as const }, { stale: "review" }]) {
    expect(boardSpecOffered({ ...node, meta: { ...node.meta, ...meta } }, "anton")).toBeFalse();
  }
});
