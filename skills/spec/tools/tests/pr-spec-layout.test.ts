import { describe, expect, test } from "bun:test";
import type { PhaseEdges } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { WorkKind } from "../core/work-kind";
import { baseBranchOf, branchOf, groupBranch, laneOf, phasesOnBranch, pickGroup, specLayout, type SpecLayout } from "../pr/groups";
import { isFinalPrGroup } from "../plan/docs/default-pr-group";
import { prTreeName } from "../plan/docs/pr-doc";
import { placeOf } from "../pr/phase-place";
import { phaseEdges, phaseState } from "./factories";

function spec(phases: PhaseState[]): SpecState {
  return { spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases };
}

const grouped = (id: string, pr: string | undefined, extra: Partial<PhaseState> = {}) => phaseState({ id, edges: phaseEdges({ declared: true, ...(pr ? { pr } : {}) }), ...extra });
const ids = (phases: readonly PhaseState[] | undefined) => phases?.map((phase) => phase.id);

describe("specLayout outside spec-branch mode", () => {
  test("a spec with no pr: groups has no mode and one group on feat/<spec>", () => {
    const layout = specLayout(spec([grouped("1", undefined), grouped("2", undefined)]), { cutFrom: "abc", shipAlone: [] });
    expect(layout.mode).toBe("per-group");
    expect([...layout.groups.keys()]).toEqual(["default"]);
    expect(layout.groups.get("default")).toMatchObject({ branch: "feat/x", base: { kind: "default" }, shipsAlone: false });
    expect(layout.ungrouped).toEqual([]);
    expect(layout.finalPr).toBeUndefined();
  });

  test("without specBranch every group ships to the default branch on its own branch", () => {
    const layout = specLayout(spec([grouped("1", "A"), grouped("2", "B")]));
    expect(layout.mode).toBe("per-group");
    expect(layout.groups.get("B")).toMatchObject({ branch: "feat/x-pr-b", base: { kind: "default" }, shipsAlone: false });
  });
});

describe("specLayout in spec-branch mode", () => {
  const mixed = spec([
    grouped("1", "A", { done: true }),
    grouped("2", "A"),
    grouped("3", "D"),
    grouped("4", undefined),
    grouped("5", undefined, { done: true }),
    grouped("6", undefined, { code: false }),
  ]);
  const layout = specLayout(mixed, { cutFrom: "abc", shipAlone: ["d"] });

  test("lanes are cut from feat/<spec>; ship-alone groups from the default branch", () => {
    expect(layout.mode).toBe("spec-branch");
    expect(layout.groups.get("A")).toMatchObject({ branch: "feat/x-pr-a", base: { kind: "spec-branch", branch: "feat/x" }, shipsAlone: false });
    expect(layout.groups.get("D")).toMatchObject({ branch: "feat/x-pr-d", base: { kind: "default" }, shipsAlone: true });
  });

  test("open code phases with no pr: are ungrouped, not a group; done and task phases are left alone", () => {
    expect(ids(layout.ungrouped)).toEqual(["4"]);
    expect(layout.groups.has("default")).toBe(false);
  });

  test("the final PR goes from feat/<spec> and carries every lane phase, not the ship-alone ones", () => {
    expect(layout.finalPr?.head).toBe("feat/x");
    expect(ids(layout.finalPr?.phases)).toEqual(["1", "2"]);
  });
});

describe("branchOf", () => {
  test("group default is feat/<spec> in either mode; any other group is its lane branch", () => {
    const on = specLayout(spec([grouped("1", "A")]), { cutFrom: "abc", shipAlone: [] });
    const off = specLayout(spec([grouped("1", undefined)]));
    expect(branchOf(on, "default")).toBe("feat/x");
    expect(branchOf(off, "default")).toBe("feat/x");
    expect(branchOf(on, "A")).toBe("feat/x-pr-a");
  });
});

describe("baseBranchOf", () => {
  const phases = [grouped("1", "A"), grouped("2", "D")];

  test("a lane is cut from feat/<spec>, a ship-alone group from the default branch", () => {
    const layout = specLayout(spec(phases), { cutFrom: "abc", shipAlone: ["D"] });
    expect([baseBranchOf(layout, "A", "main"), baseBranchOf(layout, "D", "main")]).toEqual(["feat/x", "main"]);
  });

  test("outside the mode, an unknown group or no layout, the default branch", () => {
    expect(baseBranchOf(specLayout(spec(phases)), "A", "main")).toBe("main");
    expect(baseBranchOf(specLayout(spec(phases), { cutFrom: "abc", shipAlone: [] }), "Z", "main")).toBe("main");
    expect(baseBranchOf(undefined, undefined, "trunk")).toBe("trunk");
  });
});

describe("laneOf", () => {
  const phases = [grouped("1", "A"), grouped("2", "D")];

  test("a lane's branch names its group; a ship-alone group and the spec branch are not lanes", () => {
    const layout = specLayout(spec(phases), { cutFrom: "abc", shipAlone: ["D"] });
    expect(["feat/x-pr-a", "feat/x-pr-d", "feat/x", "feat/x-ph-10b"].map((branch) => laneOf(layout, branch))).toEqual(["A", undefined, undefined, undefined]);
  });

  test("outside spec-branch mode nothing is a lane", () => {
    expect(laneOf(specLayout(spec(phases)), "feat/x-pr-a")).toBeUndefined();
  });
});

describe("the final PR's group", () => {
  const phases = [grouped("1", "A"), grouped("2", "B", { done: true }), grouped("3", "D")];
  const on = specLayout(spec(phases), { cutFrom: "abc", shipAlone: ["D"] });

  test("isFinalPrGroup: default, any case, in spec-branch mode only", () => {
    expect([isFinalPrGroup(on, "default"), isFinalPrGroup(on, "Default"), isFinalPrGroup(on, "A"), isFinalPrGroup(on, undefined)]).toEqual([true, true, false, false]);
    expect(isFinalPrGroup(specLayout(spec(phases)), "default")).toBe(false);
  });

  test("its tree is cut from feat/<spec> itself, so a missing origin branch refuses instead of cutting from main", () => {
    expect(baseBranchOf(on, "default", "main")).toBe("feat/x");
  });

  test("pickGroup: no group, or default, is the final PR over every lane phase", () => {
    const named = pickGroup(spec(phases), "default", on);
    const unnamed = pickGroup(spec(phases), undefined, on);
    expect(named.ok && { name: named.value.name, phases: ids(named.value.phases) }).toEqual({ name: "default", phases: ["1", "2"] });
    expect(unnamed.ok && unnamed.value.name).toBe("default");
    expect(groupBranch(on, { name: "default", phases: [] })).toBe("feat/x");
  });

  test("pickGroup: a ship-alone group still resolves to itself", () => {
    const shipAlone = pickGroup(spec(phases), "d", on);
    expect(shipAlone.ok && groupBranch(on, shipAlone.value)).toBe("feat/x-pr-d");
  });

  test("outside the mode, default names the group of phases with no pr:", () => {
    const plain = spec([grouped("1", undefined)]);
    const picked = pickGroup(plain, "default", specLayout(plain));
    expect(picked.ok && ids(picked.value.phases)).toEqual(["1"]);
    expect(picked.ok && groupBranch(specLayout(plain), picked.value)).toBe("feat/x");
  });

  test("outside the mode, several groups and none named still asks for one", () => {
    const off = specLayout(spec(phases));
    expect(pickGroup(spec(phases), undefined, off)).toMatchObject({ ok: false });
  });
});

describe("phasesOnBranch", () => {
  const phases = [grouped("1", "A"), grouped("2", "B"), grouped("3", "D")];

  test("feat/<spec> ships every lane phase in the mode; a group's branch ships its own; anything else nothing", () => {
    const on = specLayout(spec(phases), { cutFrom: "abc", shipAlone: ["D"] });
    expect([ids(phasesOnBranch(on, "feat/x")), ids(phasesOnBranch(on, "feat/x-pr-d")), ids(phasesOnBranch(on, "feat/y"))]).toEqual([["1", "2"], ["3"], []]);
    expect(ids(phasesOnBranch(specLayout(spec(phases)), "feat/x-pr-b"))).toEqual(["2"]);
  });
});

describe("prTreeName", () => {
  test("default is the spec's own tree, never feat/<spec>-pr-default", () => {
    expect(prTreeName("x", "default")).toEqual({ branch: "feat/x", folder: "x" });
    expect(prTreeName("x", "B")).toEqual({ branch: "feat/x-pr-b", folder: "x-pr-b" });
  });
});

describe("placeOf", () => {
  const waiting = (id: string, work: WorkKind, edges: Partial<PhaseEdges>) => phaseState({ id, code: false, work, edges: phaseEdges({ declared: true, ...edges }) });
  const phases = [grouped("1", undefined), grouped("2", undefined, { code: false }), grouped("3", undefined, { code: false, work: "ask" }), grouped("4", "A"),
    waiting("7", "setup", {}), waiting("9.10", "check", { needsMerged: ["1"] }), waiting("2b-pre", "check", { needsDeployed: ["1"] }),
    { ...waiting("8", "setup", { pr: "A" }), done: true }];
  const state = spec(phases);
  const placed = (id: string, layout?: SpecLayout) => {
    const { name, base, phases: sharing } = placeOf(state, layout, phases.find((phase) => phase.id === id)!);
    return [name.branch, name.folder, base.kind === "default" ? "main" : base.branch, sharing.join(" ")];
  };

  test.each([
    ["a spec without a shared branch", specLayout(state), "main"],
    ["a spec with one", specLayout(state, { cutFrom: "abc", shipAlone: [] }), "feat/x"],
    ["a spec whose shared branch was cut again", specLayout(state, { cutFrom: "a".repeat(40), shipAlone: [], isolated: true }), "crew/x-aaaaaaaaaaaa"],
  ])("in %s setup and checks have a place each, and code keeps its own without them", (_name, layout, shared) => {
    expect(placed("7", layout)).toEqual(["work/x/7", "x-work-7", shared, "7"]);
    expect(placed("9.10", layout)).toEqual(["work/x/9.10", "x-work-9.10", "main", "9.10"]);
    expect(placed("2b-pre", layout)).toEqual(["work/x/2b-pre", "x-work-2b-pre", "main", "2b-pre"]);
    expect(placed("8", layout)).toEqual(["work/x/8", "x-work-8", shared, "8"]);
    expect(placed("1", layout)).toEqual(["feat/x", "x", "main", "1 2 3"]);
    expect(placed("4", layout)).toEqual(["feat/x-pr-a", "x-pr-a", shared, "4"]);
    // Nothing that ships knows them.
    expect([...layout.groups.values()].flatMap((group) => ids(group.phases)!).filter((id) => !["1", "4"].includes(id))).toEqual([]);
  });

  test("a phase that the layout doesn't know yet never falls back to the spec's branch", () => {
    expect(placed("7", specLayout(spec([])))).toEqual(["work/x/7", "x-work-7", "main", "7"]);
    expect(placed("7", undefined)).toEqual(["work/x/7", "x-work-7", "main", "7"]);
  });
});
