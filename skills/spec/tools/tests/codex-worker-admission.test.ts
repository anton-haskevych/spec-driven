import { afterEach, beforeEach, expect, test } from "bun:test";
import { heldPhaseData, phaseBrief } from "../crew/brief";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-admission-"); });
afterEach(() => tree.cleanup());

test("only the active lane brief carries merge instructions and the approval boundary", () => {
  const brief = { overseer: "owner", spec: "alpha", tree: "/lane", target: { phase: "3d" },
    specBranch: "feat/alpha", notes: ["first\nsecond"] };
  const active = phaseBrief(brief);
  expect(active).toContain("merge-back alpha --push");
  expect(active).toContain("never the user's approval");
  expect(active).toContain("hold-for-review");
  const inert = heldPhaseData(brief);
  expect(inert).not.toContain("merge-back");
  expect(inert.split("\n")).toHaveLength(1);
  expect(JSON.parse(inert).notes).toEqual(brief.notes);
});

test("the worker distinguishes transient contention from lost support without self-review", () => {
  const brief = phaseBrief({ spec: "alpha", overseer: "owner", tree: "/lane", notes: [], target: { phase: "1" } });
  expect(brief).toContain("retry");
  expect(brief).toContain("same owned session");
  expect(brief).toContain("self-review");
});

