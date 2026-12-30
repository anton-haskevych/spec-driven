import { describe, expect, test } from "bun:test";
import type { SpecState } from "../core/spec-state";
import { renderBrief } from "../crew/brief";
import { laneSpecBranch, specLayout } from "../pr/groups";
import { phaseState } from "./factories";

describe("renderBrief", () => {
  test("a worker's brief: overseer, phase, tree, ship mode, the rules pointer and the notes", () => {
    const brief = renderBrief({ overseer: "4877", spec: "checkout", target: { phase: "3" }, tree: "/trees/checkout-pr-a",
      ship: { mode: "hold-for-review", from: "spec" }, notes: ["Fresh tree: work through gate fresh-tree"], instructions: [] });
    expect(brief).toContain("overseer session 4877");
    expect(brief).toContain("Spec checkout · phase 3 · tree /trees/checkout-pr-a");
    expect(brief).toContain("hold-for-review");
    expect(brief).toContain("checks before claiming");
    expect(brief).toContain("execute.md → Crew worker");
    expect(brief).toContain("handoff.md §4 → Crew worker");
    expect(brief).toContain("never the user's approval");
    expect(brief).toContain("Fresh tree: work through gate fresh-tree");
  });

  test("a sitter without a configured ship mode follows its PR assignment", () => {
    const brief = renderBrief({ overseer: "4877", spec: "checkout", target: { group: "B" }, tree: "/t", notes: [], instructions: [] });
    expect(brief).toContain("Spec checkout · PR group B · tree /t");
    expect(brief).toContain("babysit.md");
    expect(brief).not.toMatch(/overseer asks|overseer handles|execute\.md|handoff\.md/);
    expect(brief).toContain("never the user's approval");
    expect(brief).not.toContain("Notes from the overseer:");
  });

  test("a ship mode from settings says where it came from", () => {
    const brief = renderBrief({ overseer: "4877", spec: "checkout", target: { phase: "3" }, tree: "/t", ship: { mode: "auto", from: "settings" }, notes: [], instructions: [] });
    expect(brief).toContain("Ship mode for this spec: auto (settings pr.ship). The overseer handles the PR.");
  });

  test("a lane worker's brief names the spec branch, its merge-back steps and the no-other-branches rule", () => {
    const brief = renderBrief({ overseer: "4877", spec: "checkout", target: { phase: "3" }, tree: "/t", ship: { mode: "auto", from: "spec" }, specBranch: "feat/checkout", notes: [], instructions: [] });
    expect(brief.split("\n").slice(1, 3)).toEqual([
      "Spec checkout · phase 3 · tree /t",
      "Spec branch: feat/checkout. Before coding: merge-back checkout. At handoff: merge-back checkout, the gates it names, then finish checkout. Never create or push other branches.",
    ]);
  });

  test("a setup or check worker hears of its own branch and of no PR, and one that only finishes hears of no merge-back", () => {
    const given = { overseer: "4877", spec: "tags", target: { phase: "9" }, tree: "/t", ownBranch: "work/tags/9", notes: [], instructions: [] };
    const brief = renderBrief(given), last = renderBrief({ ...given, mergeBack: true });
    expect(brief).toContain("Own branch: work/tags/9. Commit everything here. At handoff finish tags sends its documents to main and the branch to origin. Other files stay on it and don't ship.");
    expect(brief).not.toMatch(/Ship mode|Spec branch|Only finishing/);
    expect(last).toContain("Only finishing is left. Every task of phase 9 is done");
    expect(last).not.toMatch(/merge back|merge-back tags/);
  });

  test("a lane with no ship mode set says the final PR holds for review; outside the mode there is no spec-branch line", () => {
    const lane = renderBrief({ overseer: "4877", spec: "checkout", target: { phase: "3" }, tree: "/t", specBranch: "feat/checkout", notes: [], instructions: [] });
    expect(lane).toContain("Ship mode for this spec: hold-for-review (nothing set: the final PR holds for review). The overseer handles the PR.");
    expect(renderBrief({ overseer: "4877", spec: "checkout", target: { phase: "3" }, tree: "/t", notes: [], instructions: [] })).not.toContain("Spec branch:");
  });
});

describe("laneSpecBranch", () => {
  const state: SpecState = {
    spec: { name: "checkout", dir: "/specs/checkout" },
    hasProgress: true,
    phases: [phaseState({ id: "3", edges: { ...phaseState().edges, pr: "A" } }), phaseState({ id: "5", edges: { ...phaseState().edges, pr: "D" } })],
  };
  const on = specLayout(state, { cutFrom: "c0ffee", shipAlone: ["D"] });

  test("a lane's branch gives the spec branch; a ship-alone group, an unknown branch and a spec outside the mode give none", () => {
    expect(laneSpecBranch(on, "feat/checkout-pr-a")).toBe("feat/checkout");
    expect(laneSpecBranch(on, "feat/checkout-pr-d")).toBeUndefined();
    expect(laneSpecBranch(on, "feat/elsewhere")).toBeUndefined();
    expect(laneSpecBranch(specLayout(state), "feat/checkout-pr-a")).toBeUndefined();
  });
});
